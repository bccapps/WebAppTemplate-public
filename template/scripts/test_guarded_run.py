"""Exercise the guard using fake counters and small, model-free children."""
from __future__ import annotations

import fcntl
import os
from pathlib import Path
import signal
import subprocess
import sys
import tempfile
import time
import unittest


GUARD = Path(__file__).with_name("guarded_run.sh")
# One gigabyte in `ps` units (KB).
GB = 1024 * 1024


SYSCTL = """case "$*" in
  *pressure_level*) echo 1 ;;
  *memsize*) echo 38654705664 ;;
  *) echo 'total = 0.00M used = 0.00M free = 0.00M' ;;
esac"""


# Every fake command is a link to this one file, which runs the body written for its
# name. macOS checks each new executable on its first run (0.5 to 1.5 s measured):
# one file per command and per test made the suite take minutes and time out.
STAND_IN = '#!/bin/bash\n. "${0%/*}/../bodies/${0##*/}"\n'
# A child that holds until its ".stop" file appears, or its folder is gone.
HOLD = 'printf x > "$1"; while [ -d "${1%/*}" ] && [ ! -e "$1.stop" ]; do /bin/sleep 0.05; done'
# Only bounds a hang; generous because the machine may be busy with other work.
TIMEOUT = 30


class GuardedRunTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        shared = tempfile.TemporaryDirectory(prefix="guard-stand-in-")
        cls.addClassCleanup(shared.cleanup)
        cls.stand_in = Path(shared.name) / "stand-in"
        cls.stand_in.write_text(STAND_IN)
        cls.stand_in.chmod(0o700)

    def setUp(self) -> None:
        self.directory = tempfile.TemporaryDirectory(prefix="guard-counters-")
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)
        self.bin = self.root / "bin"
        self.bin.mkdir()
        (self.root / "bodies").mkdir()
        self.marker = self.root / "started"
        self.command("uname", "echo Darwin")
        self.command("memory_pressure", "echo 'System-wide memory free percentage: 80%'")
        self.extra: dict[str, str] = {}
        self.registry = self.root / "registry"
        self.peaks = self.root / "cache" / "peaks"
        self.command("sysctl", SYSCTL)
        self.available(25000)
        self.command("ps", "echo '1 0 1000 01:00 0.0 launchd'")
        self.command("lsof", "exit 1")
        self.command("sleep", "/bin/sleep 0.02")

    def command(self, name: str, body: str) -> None:
        """Write one deterministic replacement for an operating-system probe."""
        (self.root / "bodies" / name).write_text(body + "\n")
        if not (self.bin / name).exists():
            (self.bin / name).symlink_to(self.stand_in)

    def available(self, megabytes: int) -> None:
        """Fake `vm_stat` (16 KB pages): four kinds of pages count, the active ones do not."""
        page = 64  # pages per MB
        rows = {"free": 1000, "active": 9000, "inactive": megabytes - 1300, "speculative": 200, "wired down": 5000, "purgeable": 100}
        listing = "\n".join(f"Pages {kind}: {count * page}." for kind, count in rows.items())
        self.command("vm_stat", f"echo 'Mach Virtual Memory Statistics: (page size of 16384 bytes)\n{listing}'")

    def pressure(self, level: str) -> None:
        """Fake kernel pressure level: 1 normal, 2 warning, 4 critical."""
        self.command("sysctl", SYSCTL.replace("echo 1 ;;", f"echo {level} ;;"))

    def runGuard(self, long: bool = False) -> subprocess.CompletedProcess[str]:
        """Launch only a marker write, optionally followed by a sleeping child."""
        script = 'printf started > "$1"'
        if long:
            script += '; exec /bin/sleep 10'
        return subprocess.run(
            ["/bin/bash", str(GUARD), "--", "/bin/bash", "-c", script, "child", str(self.marker)],
            env=self.environment(), text=True, capture_output=True, timeout=TIMEOUT, check=False,
        )

    def environment(self) -> dict[str, str]:
        """Fake probes first in PATH, and a registry private to this test."""
        return {**os.environ, "PATH": f"{self.bin}:/usr/bin:/bin",
                "GUARD_REGISTRY": str(self.registry), "GUARD_PROC": str(self.root / "proc"),
                "GUARD_PEAKS": str(self.peaks), **self.extra}

    def start(self, *command: str, options: tuple[str, ...] = (), cwd: Path | None = None) -> subprocess.CompletedProcess[str]:
        """Run the guard around `command`, whose tool is a stand-in that only exits 0."""
        tool = self.bin / Path(command[0]).name
        if not tool.exists():
            self.command(tool.name, "exit 0")
        return subprocess.run(
            ["/bin/bash", str(GUARD), *options, "--", *command],
            env=self.environment(), cwd=cwd or self.root, text=True, capture_output=True, timeout=TIMEOUT, check=False,
        )

    def processes(self, *rows: str, etime: str = "01:00", cpu: str = "50.0") -> None:
        """Fake `ps` table; each row is "pid ppid rss command line", of a busy process started a minute ago."""
        listing = self.root / "ps.txt"
        table = [row.split(" ", 3) for row in ("1 0 1000 launchd", *rows)]
        listing.write_text("".join(f"{pid} {ppid} {rss} {etime} {cpu} {line}\n" for pid, ppid, rss, line in table))
        self.command("ps", f'cat "{listing}"')

    def reserve(self, pid: int, cap: int = 6144, exclusive: int = 0, builds: int = 0, folder: str = "/elsewhere") -> str:
        """Register a guard as another session would; returns its `ps` row."""
        self.registry.mkdir(mode=0o700, exist_ok=True)
        (self.registry / str(pid)).write_text(f"{cap} {exclusive} {builds} {folder}\nother command\n")
        return f"{pid} 1 2000 bash tools/guarded_run.sh -- other command"

    def age(self, pid: int, seconds: int) -> None:
        """Date a reservation back, as if it had been written that long ago."""
        written = time.time() - seconds
        os.utime(self.registry / str(pid), (written, written))

    def assertStarted(self, result: subprocess.CompletedProcess[str]) -> None:
        self.assertEqual(result.returncode, 0, result.stderr)

    def assertRefused(self, result: subprocess.CompletedProcess[str], reason: str) -> None:
        self.assertEqual(result.returncode, 3, result.stderr)
        self.assertIn(reason, result.stderr)

    def failAfterStartup(self, name: str, success: str) -> None:
        """Make a probe available at startup and inaccessible during monitoring."""
        state = self.root / (name + "-called")
        self.command(name, f'if [[ -f "{state}" ]]; then exit 1; fi\ntouch "{state}"\n{success}')

    def testHealthyCountersRunChild(self) -> None:
        result = self.runGuard()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertTrue(self.marker.exists())

    def testUnreadableProcessTableRefusesBeforeStarting(self) -> None:
        self.command("ps", "exit 1")
        result = self.runGuard()
        self.assertEqual(result.returncode, 3, result.stderr)
        self.assertFalse(self.marker.exists())

    def testUnreadableSwapRefusesBeforeStarting(self) -> None:
        self.command("sysctl", "exit 1")
        result = self.runGuard()
        self.assertEqual(result.returncode, 3, result.stderr)
        self.assertFalse(self.marker.exists())

    def testMalformedFreeMemoryRefusesBeforeStarting(self) -> None:
        self.command("memory_pressure", "echo unavailable")
        result = self.runGuard()
        self.assertEqual(result.returncode, 3, result.stderr)
        self.assertFalse(self.marker.exists())

    def testUnreadablePressureOrAvailableMemoryRefusesBeforeStarting(self) -> None:
        self.pressure("")
        self.assertRefused(self.runGuard(), "monitoring is unavailable")
        self.pressure("1")
        self.command("vm_stat", "echo 'Pages free: 10.'")
        self.assertRefused(self.runGuard(), "monitoring is unavailable")
        self.assertFalse(self.marker.exists())

    def testCriticalPressureStopsChild(self) -> None:
        self.command("sysctl", SYSCTL.replace("echo 1 ;;", f'[[ -e "{self.marker}" ]] && echo 4 || echo 1 ;;'))
        result = self.runGuard(long=True)
        self.assertTrue(self.marker.exists())
        self.assertEqual(result.returncode, 90, result.stderr)
        self.assertIn("GUARD KILLED: critical memory pressure", result.stderr)

    def testLostProcessMonitoringStopsChild(self) -> None:
        self.failAfterStartup("tree_ps", "echo '1 0 1000'")
        # Startup reads `ps` with the command lines too; only the later, bare reads fail.
        self.command("ps", 'case "$*" in *args=*) echo "1 0 1000 01:00 0.0 launchd" ;; *) exec tree_ps ;; esac')
        result = self.runGuard(long=True)
        self.assertTrue(self.marker.exists())
        self.assertEqual(result.returncode, 93, result.stderr)
        self.assertIn("GUARD KILLED", result.stderr)

    def testLostSwapMonitoringStopsChild(self) -> None:
        self.failAfterStartup("swap_sysctl", SYSCTL)
        self.command("sysctl", 'case "$*" in *pressure_level*) echo 1 ;; *memsize*) echo 38654705664 ;; *) exec swap_sysctl "$@" ;; esac')
        result = self.runGuard(long=True)
        self.assertTrue(self.marker.exists())
        self.assertEqual(result.returncode, 93, result.stderr)

    # --- several commands at once: the memory budget ---

    def testSecondCommandStartsWhenTheBudgetAllowsIt(self) -> None:
        # 25000 available - 6144 reserved - 3072 = 15784 MB left, 4096 to keep.
        self.processes(self.reserve(100))
        self.assertStarted(self.start("cargo", "test"))

    def testBudgetCountsWhatRunningCommandsMayStillClaim(self) -> None:
        # Available memory still looks fine, but three reservations are not used yet.
        self.processes(self.reserve(100), self.reserve(101), self.reserve(102))
        self.assertRefused(self.start("cargo", "test"), "memory budget")

    def testMemoryAlreadyTakenIsNotCountedTwice(self) -> None:
        # Same three commands, each already using 5 GB: available memory reflects it.
        rows = [self.reserve(pid) for pid in (100, 101, 102)]
        self.processes(*rows, *(f"{pid + 100} {pid} {5 * GB} worker" for pid in (100, 101, 102)))
        self.assertStarted(self.start("cargo", "test"))

    def testLowerCapFitsWhereTheDefaultDoesNot(self) -> None:
        self.processes(self.reserve(100), self.reserve(101))
        self.available(19000)
        self.assertRefused(self.start("cargo", "test"), "memory budget")
        self.assertStarted(self.start("cargo", "test", options=("--max-rss-mb", "2000")))

    def testTheMemoryApplicationsUseIsNotRoom(self) -> None:
        # The real case of 2026-12-22: "63 % free" on 36 GB, far less really available.
        self.command("memory_pressure", "echo 'System-wide memory free percentage: 63%'")
        self.available(13000)
        self.processes(self.reserve(100))
        self.assertRefused(self.start("cargo", "test"), "memory budget: 13000 MB available")
        self.processes(self.reserve(100, cap=3000))
        self.assertStarted(self.start("cargo", "test", options=("--max-rss-mb", "3000")))

    def testASmallCommandIsNotRefusedWithPlentyAvailable(self) -> None:
        # Refused on 2026-12-23: a targeted jest or `tsc`, counted 6 GB each, with 12 to 16 GB available.
        for available, promised in ((15949, 3735), (14891, 6647), (12656, 4401), (12375, 4459)):
            with self.subTest(available=available):
                self.available(available)
                self.processes(self.reserve(100, cap=promised + 2))
                self.assertStarted(self.start("npx", "tsc", "--noEmit"))

    def testProbesIgnoreTheLocaleAndTheCommandKeepsIt(self) -> None:
        # A French `sysctl` writes "0,00M": every command was refused.
        self.command("sysctl", SYSCTL.replace("*) echo 'total", "*) [ \"$LC_ALL\" = C ] || { echo 'used = 0,00M'; exit; }; echo 'total"))
        self.extra = {"LC_ALL": "fr_FR.UTF-8"}
        self.command("cargo", f'echo "$LC_ALL" >"{self.marker}"')
        self.assertStarted(self.start("cargo", "test"))
        self.assertEqual(self.marker.read_text().strip(), "fr_FR.UTF-8")

    # --- known peaks ---

    def peak(self, megabytes: int, *command: str, options: tuple[str, ...] = (), code: int = 0, last: str = ":") -> subprocess.CompletedProcess[str]:
        """Run `command`, which holds `megabytes` as long as the guard needs to see it, then does `last`."""
        listing = self.root / "ps.txt"
        if not listing.exists():
            self.processes()
        row = f'{{print $1, $2, (index($0, "/bin/{command[0]} ") ? {megabytes * 1024} : 0)}}'
        held = f"/bin/ps -axo pid=,ppid=,args= | awk '{row}'"
        self.command("ps", f'case "$*" in *args=*) cat "{listing}" ;; *) {held} ;; esac')
        self.marker.unlink(missing_ok=True)
        self.command(command[0], f'touch "{self.marker}"; /bin/sleep 1; {last}; exit {code}')
        result = self.start(*command, options=options)
        self.command(command[0], "exit 0")
        return result

    def assertReserves(self, megabytes: int, result: subprocess.CompletedProcess[str]) -> None:
        self.assertIn(f", {megabytes} MB reserved, caps:", result.stderr)

    def testAKnownPeakReplacesTheDefaultReservation(self) -> None:
        unknown = self.peak(2400, "cargo", "test")
        self.assertReserves(3072, unknown)
        self.assertIn("rss>6144MB", unknown.stderr)
        self.assertReserves(3000, self.start("cargo", "test"))
        self.assertReserves(3072, self.start("cargo", "build"))

    def testTheHighestPeakCountsWithAFloor(self) -> None:
        self.peak(300, "cargo", "test")
        self.assertReserves(2048, self.start("cargo", "test"))
        self.peak(2400, "cargo", "test")
        self.peak(300, "cargo", "test")
        self.assertReserves(3000, self.start("cargo", "test"))

    def testAPeakBelongsToItsFolder(self) -> None:
        self.peak(2400, "cargo", "test")
        (self.root / "other").mkdir()
        self.assertReserves(3072, self.start("cargo", "test", cwd=self.root / "other"))

    def testThreeSimilarCommandsAreEnoughToKnow(self) -> None:
        for name, megabytes in (("a", 2400), ("b", 2000)):
            self.peak(megabytes, "npx", "jest", f"src/{name}.spec.ts")
        self.assertReserves(3072, self.start("npx", "jest", "src/d.spec.ts"))
        self.peak(2200, "npx", "jest", "src/c.spec.ts", "src/e.spec.ts")
        self.assertReserves(2800, self.start("npx", "jest", "src/d.spec.ts"))
        self.assertReserves(3072, self.start("npx", "jest"))

    def testOneGiantRunDoesNotWeighOnSimilarCommands(self) -> None:
        # 2026-12-24: 900 test files in one run had every small `flutter test` reserve 6 GB.
        for name, megabytes in (("a", 2000), ("giant", 6000), ("b", 2100), ("c", 2200)):
            self.peak(megabytes, "npx", "jest", f"src/{name}.spec.ts")
        self.assertReserves(2800, self.start("npx", "jest", "src/d.spec.ts"))
        self.assertReserves(6144, self.start("npx", "jest", "src/giant.spec.ts"))

    def testAFailedRunSaysNothing(self) -> None:
        self.assertEqual(self.peak(2400, "cargo", "test", code=1).returncode, 1)
        self.assertReserves(3072, self.start("cargo", "test"))

    def testOldOrDamagedLinesAreIgnored(self) -> None:
        self.peak(2400, "cargo", "test")
        _, exact, similar, _ = self.peaks.read_text().split()
        self.peaks.write_text(f"1000 {exact} {similar} 2400\n{int(time.time())} {exact} {similar} much\nnoise\n")
        self.assertReserves(3072, self.start("cargo", "test"))

    def testAnExplicitCapIsALimitNotTheReservation(self) -> None:
        capped = ("--max-rss-mb", "5000")
        self.assertReserves(5000, self.start("cargo", "test", options=capped))
        self.peak(2400, "cargo", "test")
        known = self.start("cargo", "test", options=capped)
        self.assertReserves(3000, known)
        self.assertIn("rss>5000MB", known.stderr)
        killed = self.peak(3500, "cargo", "test", options=("--max-rss-mb", "3000"))
        self.assertEqual(killed.returncode, 92, killed.stderr)
        self.assertReserves(4400, self.start("cargo", "test"))

    def testARefusalRecallsTheKnownPeak(self) -> None:
        self.processes(self.reserve(100), self.reserve(101))
        self.available(19000)
        self.assertRefused(self.start("cargo", "test"), "give a lower --max-rss-mb")
        self.processes()
        self.peak(2400, "cargo", "test")
        self.command("ps", f'cat "{self.root / "ps.txt"}"')
        self.processes(self.reserve(100), self.reserve(101))
        self.assertRefused(self.start("cargo", "test"), "it peaks around 2400 MB")

    def testAnOutgrownReservationFollowsTheCommand(self) -> None:
        self.peak(2400, "cargo", "test")
        seen = self.root / "seen"
        grown = self.peak(3500, "cargo", "test", last=f'cat "{self.registry}"/[0-9]* >"{seen}"')
        self.assertStarted(grown)
        self.assertReserves(3000, grown)
        self.assertEqual(seen.read_text().split()[0], "4375")
        self.assertReserves(4400, self.start("cargo", "test"))

    def testAnUnexpectedCommandIsKilledWhenTheOthersRunShort(self) -> None:
        self.processes(self.reserve(100))
        bodies = []
        for megabytes in (4000, 15500):
            self.available(megabytes)
            bodies.append((self.root / "bodies" / "vm_stat").read_text())
        self.command("vm_stat", f'if [ -e "{self.marker}" ]; then\n{bodies[0]}else\n{bodies[1]}fi')
        killed = self.peak(3500, "cargo", "test")
        self.assertEqual(killed.returncode, 92, killed.stderr)
        self.assertIn("over its reservation", killed.stderr)
        # Announced, or alone: it goes on.
        self.peaks.unlink()
        self.assertStarted(self.peak(3500, "cargo", "test", options=("--max-rss-mb", "5000")))
        self.peaks.unlink()
        self.processes()
        self.assertStarted(self.peak(3500, "cargo", "test"))

    def testAnUnusableCacheChangesNothing(self) -> None:
        self.peaks.parent.write_text("a file where the folder should be")
        self.assertStarted(self.peak(2400, "cargo", "test"))
        self.assertReserves(3072, self.start("cargo", "test"))

    def testNoCommandLineIsKept(self) -> None:
        self.peak(2400, "env", "TOKEN=secret", "cargo", "test")
        self.assertNotIn("secret", self.peaks.read_text())

    def testAloneOnlyThePressureDecides(self) -> None:
        self.available(2000)
        self.assertStarted(self.start("cargo", "test"))
        self.pressure("2")
        self.assertRefused(self.start("cargo", "test"), "memory pressure warning with 2000 MB available")
        self.available(6143)
        self.assertRefused(self.start("cargo", "test"), "memory pressure warning")
        self.available(6144)
        self.assertStarted(self.start("cargo", "test"))
        self.pressure("4")
        self.available(25000)
        self.assertRefused(self.start("cargo", "test"), "critical memory pressure")

    def testNoStartWhereTheCommandWouldBeKilledAtOnce(self) -> None:
        self.command("memory_pressure", "echo 'System-wide memory free percentage: 24%'")
        self.assertRefused(self.start("cargo", "test"), "killed at once")

    def testFormerStartOptionIsAcceptedWithoutEffect(self) -> None:
        result = self.start("cargo", "test", options=("--min-free", "99"))
        self.assertStarted(result)
        self.assertIn("no effect", result.stderr)

    def testLinuxCounters(self) -> None:
        self.command("uname", "echo Linux")
        (self.bin / "memory_pressure").unlink()
        proc = self.root / "proc"
        (proc / "pressure").mkdir(parents=True)
        def machine(available: int, some: float = 0, full: float = 0, total: int = 32) -> None:
            (proc / "meminfo").write_text(f"MemTotal: {total * GB} kB\nMemAvailable: {available * 1024} kB\nSwapTotal: 0 kB\nSwapFree: 0 kB\n")
            (proc / "pressure" / "memory").write_text(f"some avg10={some} avg60=0.00 total=1\nfull avg10={full} avg60=0.00 total=1\n")
        machine(20000)
        self.assertStarted(self.start("cargo", "test"))
        machine(20000, some=12.5)
        self.assertStarted(self.start("cargo", "test"))
        machine(20000, some=30, full=10.0)
        self.assertRefused(self.start("cargo", "test"), "critical memory pressure")
        machine(3000)
        self.assertRefused(self.start("cargo", "test"), "memory pressure warning with 3000 MB available")
        machine(1000)
        self.assertRefused(self.start("cargo", "test"), "critical memory pressure")
        # 12 % available: MemAvailable leaves out what applications use, unlike macOS's percentage.
        machine(4000)
        self.assertStarted(self.start("cargo", "test"))
        machine(13000)
        self.processes(self.reserve(100))
        self.assertRefused(self.start("cargo", "test"), "memory budget: 13000 MB available")
        # A small machine keeps an eighth of its memory, not half of it.
        self.processes(self.reserve(100, cap=2000))
        machine(6200, total=8)
        self.assertStarted(self.start("cargo", "test"))
        machine(5900, total=8)
        self.assertRefused(self.start("cargo", "test"), "under the 1024 MB to keep")
        # Kernels without pressure information: the available share alone decides.
        (proc / "pressure" / "memory").unlink()
        self.processes()
        self.assertStarted(self.start("cargo", "test"))

    def testReservationOfADeadGuardIsIgnored(self) -> None:
        self.reserve(100, exclusive=1)
        self.processes("100 1 2000 /usr/bin/something-else")
        self.assertStarted(self.start("cargo", "test"))
        # Its pid is free: the file goes too.
        self.processes()
        self.assertStarted(self.start("cargo", "test"))
        self.assertFalse((self.registry / "100").exists())

    def testReservationOlderThanItsProcessIsIgnored(self) -> None:
        # The guard was killed outright, and its pid now belongs to a shell that mentions one.
        self.processes(self.reserve(100, exclusive=1))
        self.assertRefused(self.start("cargo", "test"), "must stay alone")
        self.age(100, 63)
        self.assertStarted(self.start("cargo", "test"))
        # Up to the rounding of `ps` and of the file time, a doubt keeps the reservation.
        self.reserve(100, exclusive=1)
        self.age(100, 58)
        self.assertRefused(self.start("cargo", "test"), "must stay alone")

    def testElapsedTimeIsReadInEveryForm(self) -> None:
        self.reserve(100, exclusive=1)
        for etime, seconds in (("00:09", 9), ("02:03", 123), ("01:02:03", 3723), ("2-01:02:03", 176523)):
            self.command("ps", f"echo '100 1 2000 {etime} 50.0 bash tools/guarded_run.sh -- other command'")
            self.age(100, seconds - 5)
            self.assertRefused(self.start("cargo", "test"), "must stay alone")
            self.age(100, seconds + 5)
            self.assertStarted(self.start("cargo", "test"))

    def testUnreadableReservationRefuses(self) -> None:
        self.processes(self.reserve(100))
        (self.registry / "100").write_text("")
        self.assertRefused(self.start("cargo", "test"), "unreadable")

    def testAGuardThatEndsDuringTheDecisionIsNotCounted(self) -> None:
        # Its reservation is still there for the snapshot, and gone when it is read.
        self.processes(self.reserve(100, exclusive=1))
        listing, seen = self.root / "ps.txt", self.root / "seen"
        self.command("ps", f'cat "{listing}"; case "$*" in *args=*) '
                           f'[ ! -e "{seen}" ] || rm -f "{self.registry / "100"}"; : > "{seen}" ;; esac')
        result = self.start("cargo", "test")
        self.assertStarted(result)
        self.assertIn("next to 0 other(s)", result.stderr)

    def testUnusableRegistryRefuses(self) -> None:
        self.registry.write_text("not a folder")
        self.assertRefused(self.start("cargo", "test"), "registry")

    # --- commands that must stay alone ---

    def testExclusiveCommandsRefuseCompany(self) -> None:
        self.processes(self.reserve(100, cap=100))
        self.assertRefused(self.start("cargo", "test", options=("--exclusive",)), "must run alone")
        for command in (
            ("python3", "tools/export.py"),
            ("cargo", "run", "--release"),
            ("cargo", "bench"),
            ("/usr/bin/time", "-l", "runtime/recognition/bin/homr-run", "--input", "a.png"),
            ("audiveris", "-batch"),
            ("ollama", "run", "x"),
            ("llama-cli", "-m", "x.gguf"),
            ("env", "A=1", "flutter", "test", "--tags", "manual_verify_kokoro", "test/a_test.dart"),
            ("flutter", "test", "--no-pub", "--run-skipped", "test/a_test.dart"),
            ("dart", "test", "--tags=manual_bench_x"),
            ("tools/voice_sessions/run_bench.sh",),
            ("flutter", "test", "test/services/voice/conversation_scenarios_test.dart"),
            ("flutter", "test", "test/services/voice/conversation_scenarios_fake_test.dart"),
        ):
            with self.subTest(command=command):
                self.assertRefused(self.start(*command), "must run alone")

    def testOrdinaryCommandsAcceptCompany(self) -> None:
        self.processes(self.reserve(100, cap=100, builds=1))
        for command in (
            ("flutter", "test", "--no-pub", "test/a_test.dart"),
            # Portions of a suite, file by file: one name used to hold every project (2026-12-24).
            ("flutter", "test", "-j", "2", "test/a_test.dart", "test/manual_verify_x_test.dart", "test/aicm_bench_test.dart"),
            ("flutter", "test", "--exclude-tags", "manual_verify_x", "test/acoustic_replay_test.dart"),
            ("dart", "test", "test/replay_test.dart"),
            ("flutter", "test", "--exclude-tags", "parity", "test/conversation_scenarios_fake_test.dart"),
            ("python3", "-m", "unittest", "tools.test_guarded_run"),
            ("npx", "jest", "src/workbench.test.ts"),
            ("npm", "test"),
            ("npm", "run", "lint"),
            ("npm", "run", "typecheck:specs"),
            ("npm", "--prefix", "back", "run", "test:music", "--", "homr.spec.ts"),
            ("dart", "test"),
        ):
            with self.subTest(command=command):
                self.assertStarted(self.start(*command))

    def testAWholeSuiteDoesNotHoldTheMachine(self) -> None:
        # It ran alone, up to 54 min, for the few real-time tests it contains.
        (self.root / "test" / "voice").mkdir(parents=True)
        self.processes(self.reserve(100, cap=100))
        self.assertStarted(self.start("flutter", "test", "--no-pub", "-j", "2"))
        self.assertStarted(self.start("flutter", "test", "test/a_test.dart", "test/voice"))

    def testNothingStartsNextToAnExclusiveCommand(self) -> None:
        self.processes(self.reserve(100, cap=100, exclusive=1))
        self.assertRefused(self.start("cargo", "test"), "must stay alone")

    # --- the shared build folder ---

    def testTwoBuildsOfOneProjectAreRefused(self) -> None:
        project = self.root.resolve() / "app"
        (project / "macos").mkdir(parents=True)
        self.processes(self.reserve(100, cap=100, builds=1, folder=str(project)))
        test = ("flutter", "test", "test/a_test.dart")
        self.assertRefused(self.start(*test, cwd=project), "same project folder")
        self.assertRefused(self.start("xcodebuild", cwd=project / "macos"), "same project folder")
        self.assertRefused(self.start("./run.sh", "macos", cwd=self.root), "same project folder")
        self.assertRefused(self.start("npm", "run", "build", cwd=project), "same project folder")
        self.assertStarted(self.start("cargo", "test", cwd=project))

    def testBuildsOfTwoProjectsRunTogether(self) -> None:
        (self.root / "app2").mkdir()
        self.processes(self.reserve(100, cap=100, builds=1, folder=str(self.root.resolve() / "app")))
        self.assertStarted(self.start("flutter", "test", "test/a_test.dart", cwd=self.root / "app2"))

    def testBackAndFrontOfOneAppBuildTogether(self) -> None:
        app = self.root.resolve()
        for part in ("back", "front"):
            (app / part).mkdir()
        self.processes(self.reserve(100, cap=100, builds=1, folder=str(app / "back")))
        self.assertStarted(self.start("npm", "--prefix", "front", "run", "build"))
        self.assertRefused(self.start("npm", "--prefix", "back", "run", "build"), "same project folder")
        self.assertRefused(self.start("npm", "--prefix", "missing", "run", "build"), "same project folder")

    def testHelpPrintsTheRulesOnly(self) -> None:
        result = subprocess.run(["/bin/bash", str(GUARD), "--help"], text=True, capture_output=True, timeout=TIMEOUT, check=True)
        self.assertTrue(result.stdout.startswith("# guarded_run.sh"))
        self.assertIn("EXIT CODES", result.stdout)
        self.assertNotIn("set -uo", result.stdout)

    # --- heavy commands started without this guard ---
    # Their pids are above any real one: on Linux the guard looks them up in /proc.

    def testShellMentioningAHeavyCommandIsNotOne(self) -> None:
        # The deadlock of 2026-12-17: a waiting loop whose command line names the tool.
        self.processes("8000300 1 1000 /bin/zsh -c until guarded_run.sh -- cargo test; do sleep 60; done",
                       "8000301 1 1000 grep rustc xcodebuild whisper")
        self.assertStarted(self.start("cargo", "test", options=("--exclusive",)))

    def testForeignHeavyCommandCountsOnce(self) -> None:
        # cargo and its rustc children are one command: 3072 MB assumed, not 3 times that.
        self.processes("8000300 1 1000 /opt/bin/cargo build", "8000301 8000300 1000 rustc a", "8000302 8000300 1000 rustc b")
        result = self.start("cargo", "test")
        self.assertStarted(result)
        self.assertIn("next to 1 other(s)", result.stderr)

    def testForeignFlutterTestBlocksTheSameProjectOnly(self) -> None:
        self.processes("8000300 1 1000 /sdk/bin/dartvm --packages=x /sdk/flutter_tools.snapshot test --no-pub a_test.dart")
        self.command("lsof", f"echo p8000300; echo n{self.root.resolve()}")
        self.assertRefused(self.start("flutter", "test", "test/a_test.dart"),
                           "same project folder: flutter test --no-pub a_test.dart (pid 8000300")
        self.command("lsof", "echo p8000300; echo n/elsewhere")
        self.assertStarted(self.start("flutter", "test", "test/a_test.dart"))
        self.command("lsof", "exit 1")
        self.assertRefused(self.start("flutter", "test", "test/a_test.dart"), "same project folder")

    def testForeignModelProcessBlocksEverything(self) -> None:
        for line in ("/opt/homebrew/bin/llama-server -m x.gguf", "/usr/local/bin/ollama runner --model x", "python3 -m mlx_lm.server"):
            with self.subTest(line=line):
                self.processes(f"8000300 1 1000 {line}")
                self.assertRefused(self.start("cargo", "test"), "must stay alone")

    def testAnOldForeignCommandCountsForWhatItHolds(self) -> None:
        self.available(9000)
        row = "8000300 1 1000 /opt/bin/cargo build"
        self.processes(row)
        self.assertRefused(self.start("cargo", "test"), "memory budget")
        self.processes(row, etime="06:00")
        self.assertStarted(self.start("cargo", "test"))

    def testAnIdleForeignCommandHoldsNeitherMachineNorProject(self) -> None:
        self.command("lsof", f"echo p8000300; echo n{self.root.resolve()}")
        test = ("flutter", "test", "test/a_test.dart")
        for line, reason in (("/opt/homebrew/bin/llama-server -m x.gguf", "must stay alone"),
                             ("/sdk/flutter_tester --disable-vm-service", "same project folder")):
            with self.subTest(line=line):
                self.processes(f"8000300 1 1000 {line}", etime="02:00:00", cpu="40.0")
                self.assertRefused(self.start(*test), reason)
                # Just started, it may be loading: not idle yet.
                self.processes(f"8000300 1 1000 {line}", cpu="0.0")
                self.assertRefused(self.start(*test), reason)
                self.processes(f"8000300 1 1000 {line}", etime="02:00:00", cpu="0.3")
                self.assertStarted(self.start(*test))
                self.assertStarted(self.start(*test, options=("--exclusive",)))

    def testForeignWebToolsCount(self) -> None:
        # The idle Ollama service, a dev server and an editor's type server are not heavy commands.
        self.processes("8000300 1 1000 ollama serve", "8000301 1 1000 node /a/node_modules/.bin/vite --port 1",
                       "8000302 1 1000 node /a/node_modules/typescript/lib/tsserver.js")
        self.assertIn("next to 0 other(s)", self.start("cargo", "test").stderr)
        for line in ("node /a/node_modules/.bin/jest --runInBand", "node /a/node_modules/typescript/lib/tsc.js -b", "node (vitest 1)"):
            with self.subTest(line=line):
                self.processes(f"8000300 1 1000 {line}", "8000301 8000300 1000 node /a/jest-worker/processChild.js")
                self.assertIn("next to 1 other(s)", self.start("cargo", "test").stderr)
        self.processes("8000300 1 1000 node /a/node_modules/.bin/vite build")
        self.command("lsof", f"echo p8000300; echo n{self.root.resolve()}")
        self.assertRefused(self.start("npm", "run", "build"), "same project folder")

    # --- the decision alone, for a hook ---

    def testCheckDecidesWithoutRunningOrReserving(self) -> None:
        script = ("/bin/bash", "-c", f'printf x > "{self.marker}"')
        self.assertStarted(self.start(*script, options=("--check",)))
        self.assertFalse(self.marker.exists())
        self.assertFalse(self.registry.exists())
        self.processes(self.reserve(100, cap=100, exclusive=1))
        self.assertRefused(self.start(*script, options=("--check",)), "must stay alone")
        self.pressure("4")
        self.assertRefused(self.start("npx", "jest", options=("--check",)), "critical memory pressure")

    # --- real guards, real processes ---

    def realProcesses(self) -> None:
        """Real `ps`, without whatever heavy command the developer's machine runs."""
        self.command("ps", '/bin/ps "$@" | grep -vE "flutter|dart|cargo|rustc|clippy|xcodebuild|ninja|java|node |ollama|llama|whisper|mlx_lm|vllm"')

    def background(self, script: str, *options: str) -> subprocess.Popen[str]:
        """Start a real guard and wait until its child has begun."""
        process = subprocess.Popen(
            ["/bin/bash", str(GUARD), *options, "--", "/bin/bash", "-c", script, "child", str(self.marker)],
            env=self.environment(), cwd=self.bin, text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        )
        # Whatever the test's outcome, neither the guard nor its child may outlive it.
        self.addCleanup(process.communicate)
        self.addCleanup(process.terminate)
        self.addCleanup(Path(f"{self.marker}.stop").touch)
        deadline = time.monotonic() + TIMEOUT
        while not self.marker.exists() and time.monotonic() < deadline:
            time.sleep(0.02)
        self.assertTrue(self.marker.exists())
        return process

    def testTwoRealGuardsShareTheMachineThenRelease(self) -> None:
        self.realProcesses()
        first = self.background(HOLD)
        other = self.root / "other"
        other.mkdir()
        beside = self.start("env", "true", cwd=other)
        self.assertStarted(beside)
        self.assertIn("next to 1 other(s)", beside.stderr)
        self.assertRefused(self.start("env", "true", options=("--exclusive",), cwd=other), "must run alone")
        (self.root / "started.stop").touch()
        self.assertEqual(first.wait(timeout=TIMEOUT), 0)
        self.assertStarted(self.start("env", "true", options=("--exclusive",), cwd=other))

    def testAnIdleCommandReleasesEverythingButItsMemory(self) -> None:
        """A dev server, or a test that hangs: neither the machine nor the project folder stays taken."""
        self.realProcesses()
        self.extra = {"GUARD_SETTLE_S": "1"}
        guard = self.background(HOLD, "--exclusive")
        reservation = self.registry / str(guard.pid)
        deadline = time.monotonic() + TIMEOUT
        while reservation.read_text().splitlines()[2:] != ["idle"] and time.monotonic() < deadline:
            time.sleep(0.05)
        claim, alone, builds, _ = reservation.read_text().splitlines()[0].split(" ", 3)
        self.assertEqual((claim, alone, builds), ("2048", "1", "1"))
        self.assertStarted(self.start("env", "true", options=("--exclusive",), cwd=self.bin))
        self.available(5000)
        self.assertRefused(self.start("env", "true", cwd=self.bin), "memory budget")

    def testWorkEndsTheIdleState(self) -> None:
        self.extra = {"GUARD_SETTLE_S": "1"}
        busy, seen = self.root / "busy", self.root / "seen"
        self.command("ps", 'case "$*" in *args=*) echo "1 0 1000 01:00 0.0 launchd" ;; '
                           f'*) /bin/ps -axo pid=,ppid=,rss= | awk -v t="$(cat "{busy}" 2>/dev/null || echo 0:01.50)" \'{{print $0, t}}\' ;; esac')
        state = f'until [ "$(sed -n 3p "{self.registry}"/[0-9]*)" = "%s" ]; do /bin/sleep 0.05; done; echo "%s" >>"{seen}"'
        self.command("server", f'{state % ("idle", "idle")}; echo 1:02:03 >"{busy}"; {state % ("", "works")}')
        self.assertStarted(self.start("server"))
        self.assertEqual(seen.read_text().split(), ["idle", "works"])

    def together(self, count: int, *options: str) -> list[int]:
        """Exit codes of `count` guards started at once, each in a project of its own; a command that starts holds until all are decided."""
        folders = [Path(tempfile.mkdtemp(dir=self.root)) for _ in range(count)]
        guards = [subprocess.Popen(
            ["/bin/bash", str(GUARD), *options, "--", "/bin/bash", "-c", HOLD, "child", str(folder / "mark")],
            env=self.environment(), cwd=folder, text=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        ) for folder in folders]
        deadline = time.monotonic() + TIMEOUT
        while time.monotonic() < deadline and not all(
                (folder / "mark").exists() or guard.poll() is not None for folder, guard in zip(folders, guards)):
            time.sleep(0.02)
        started = sum((folder / "mark").exists() for folder in folders)
        for folder in folders:
            (folder / "mark.stop").touch()
        codes = sorted(guard.wait(timeout=TIMEOUT) for guard in guards)
        self.assertEqual(started, codes.count(0))
        return codes

    def testOfTwoExclusiveStartsOneWins(self) -> None:
        self.realProcesses()
        for _ in range(3):
            self.assertEqual(self.together(2, "--exclusive"), [0, 3])

    def testSimultaneousStartsFillTheBudget(self) -> None:
        # 2026-12-24: three commands started together counted one another, and all refused with room for two.
        self.realProcesses()
        self.available(4096 + 2 * 3072 + 500)
        self.assertEqual(self.together(4), [0, 0, 3, 3])

    def testWithoutTheLockSimultaneousStartsStaySafe(self) -> None:
        self.realProcesses()
        self.command("perl", "exit 1")
        self.command("flock", "exit 1")
        self.available(4096 + 3072 + 500)
        self.assertLessEqual(self.together(3).count(0), 1)

    def testADecisionThatNeverEndsHoldsNobodyForLong(self) -> None:
        self.registry.mkdir(mode=0o700)
        self.extra["GUARD_LOCK_S"] = "1"
        with (self.registry / ".lock").open("a") as held:
            fcntl.flock(held, fcntl.LOCK_EX)
            self.assertStarted(self.start("cargo", "test"))
            self.assertStarted(self.start("cargo", "test", options=("--check",)))

    def testTheCommandDoesNotInheritTheLock(self) -> None:
        self.command("cargo", "{ : >&213; } 2>/dev/null && exit 7; exit 0")
        self.assertStarted(self.start("cargo", "test"))

    # --- waiting for a turn ---

    def waiter(self, *options: str, command: tuple[str, ...] = ("env", "true")) -> subprocess.Popen[str]:
        """Start a guard that has to wait, in a project of its own, and return once it says so."""
        process = subprocess.Popen(
            ["/bin/bash", str(GUARD), *options, "--", *command], env=self.environment(),
            cwd=tempfile.mkdtemp(dir=self.root), text=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
        )
        self.addCleanup(process.communicate)
        self.addCleanup(process.terminate)
        self.assertIn("[guard] waiting, for", process.stderr.readline())
        return process

    def testAWaitingCommandStartsOnceThereIsRoom(self) -> None:
        self.realProcesses()
        first = self.background(HOLD, "--exclusive")
        second = self.waiter("--wait", "60")
        Path(f"{self.marker}.stop").touch()
        self.assertEqual(first.wait(timeout=TIMEOUT), 0)
        self.assertEqual(second.wait(timeout=TIMEOUT), 0)
        self.assertIn("[guard] start", second.stderr.read())

    def testAWaitingCommandHoldsNobody(self) -> None:
        self.realProcesses()
        first = self.background(HOLD)
        self.waiter("--wait", "60", "--exclusive")
        for _ in range(5):
            self.assertStarted(self.start("env", "true", cwd=Path(tempfile.mkdtemp(dir=self.root)), options=("--wait", "10")))
        self.assertIsNone(first.poll())

    def testCommandsStartedTogetherAllRunInTurn(self) -> None:
        self.realProcesses()
        self.available(4096 + 3072 + 500)
        guards = [subprocess.Popen(
            ["/bin/bash", str(GUARD), "--wait", "60", "--", "/bin/bash", "-c", "exec /bin/sleep 0.3"], env=self.environment(),
            cwd=tempfile.mkdtemp(dir=self.root), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        ) for _ in range(4)]
        self.assertEqual([guard.wait(timeout=2 * TIMEOUT) for guard in guards], [0] * 4)

    def testWaitingEndsWithTheReasonOfTheRefusal(self) -> None:
        self.processes(self.reserve(100, exclusive=1))
        self.assertIn("--wait <seconds>", self.start("cargo", "test").stderr)
        self.assertNotIn("--wait", self.start("cargo", "test", options=("--check",)).stderr)
        result = self.start("cargo", "test", options=("--wait", "3"))
        self.assertRefused(result, "GUARD REFUSED: a command that must stay alone is running")
        self.assertRegex(result.stderr, r"after \d+ s of waiting")
        self.assertEqual([file.name for file in self.registry.iterdir() if file.name != ".lock"], ["100"])

    def testWhatTimeDoesNotChangeIsRefusedAtOnce(self) -> None:
        self.registry.write_text("not a folder")
        result = self.start("cargo", "test", options=("--wait", "60"))
        self.assertRefused(result, "registry")
        self.assertNotIn("wait", result.stderr)

    def testAWaitingGuardStopsAtOnce(self) -> None:
        self.processes(self.reserve(100, exclusive=1))
        guard = self.waiter("--wait", "60")
        guard.send_signal(signal.SIGTERM)
        self.assertEqual(guard.wait(timeout=5), 143)
        self.assertFalse((self.registry / str(guard.pid)).exists())

    def testWaitNeedsSecondsAndACommandToRun(self) -> None:
        self.assertEqual(self.start("true", options=("--wait", "soon")).returncode, 2)
        self.assertEqual(self.start("true", options=("--wait",)).returncode, 2)
        self.assertEqual(self.start("true", options=("--check", "--wait", "5")).returncode, 2)

    def testNestedGuardIsCoveredByItsParent(self) -> None:
        self.realProcesses()
        nested = f'/bin/bash "{GUARD}" %s -- /bin/bash -c "exit 0"'
        self.assertStarted(self.start("/bin/bash", "-c", nested % ""))
        self.assertStarted(self.start("/bin/bash", "-c", nested % "--exclusive", options=("--exclusive",)))
        self.assertRefused(self.start("/bin/bash", "-c", nested % "--exclusive"), "guard around it")

    def testAStaleReservationNeverCoversACommand(self) -> None:
        """A caller that mentions the guard may have the pid of a guard that ended: it covers nothing."""
        self.realProcesses()
        self.registry.mkdir(mode=0o700)
        self.available(1000)
        self.background(HOLD, "--max-rss-mb", "100")
        caller = f'echo "$$"; /bin/bash "{GUARD}" --check --exclusive -- true; echo "rc=$?"; : guarded_run'
        stale = ('import os,sys,time; f=sys.argv[1]+"/"+str(os.getpid()); open(f,"w").write("6144 1 0 /tmp\\nended\\n"); '
                 'os.utime(f,(time.time()-3600,)*2); os.execv("/bin/bash",["/bin/bash","-c",sys.argv[2]])')
        result = subprocess.run([sys.executable, "-c", stale, str(self.registry), caller], env=self.environment(),
                                cwd=self.root, text=True, capture_output=True, timeout=TIMEOUT, check=False)
        self.assertTrue((self.registry / result.stdout.split()[0]).exists())
        self.assertIn("rc=3", result.stdout, result.stderr)
        self.assertIn("must run alone", result.stderr)

    def testAGuardRemovesItsReservationHoweverItEnds(self) -> None:
        def left() -> list[str]:
            # The lock file stays: removing it would let two commands hold two different locks.
            return sorted(file.name for file in self.registry.iterdir() if file.name != ".lock")
        self.assertStarted(self.start("true"))
        self.assertEqual(self.start("false").returncode, 1)
        self.processes(self.reserve(100, exclusive=1))
        self.assertRefused(self.start("cargo", "test"), "must stay alone")
        self.assertEqual(left(), ["100"])
        self.realProcesses()
        (self.registry / "100").unlink()
        guard = self.background(HOLD)
        self.assertEqual(left(), [str(guard.pid)])
        guard.send_signal(signal.SIGTERM)
        self.assertEqual(guard.wait(timeout=TIMEOUT), 143)
        self.assertEqual(left(), [])

    def testStoppingTheGuardStopsItsCommand(self) -> None:
        self.realProcesses()
        guard = self.background('printf $$ > "$1.pid"; mv "$1.pid" "$1"; exec /bin/sleep 30')
        child = int(self.marker.read_text())
        guard.send_signal(signal.SIGTERM)
        self.assertEqual(guard.wait(timeout=TIMEOUT), 143)
        with self.assertRaises(ProcessLookupError):
            os.kill(child, 0)


if __name__ == "__main__":
    unittest.main()
