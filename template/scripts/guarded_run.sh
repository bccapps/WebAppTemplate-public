#!/usr/bin/env bash

# =============================================================================
# VXFramework
#
# Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
# SPDX-License-Identifier: MIT
#
# Licensed under the MIT License. See LICENSE in the project root.
# =============================================================================

# guarded_run.sh — run a potentially memory-hungry command (flutter test, a
# build, a replay, a bench, an LLM/TTS/STT smoke test) under a memory guard.
# A test or build that runs away does not fail on its own, it swaps the whole machine
# to a halt; all the more where CPU and GPU share the memory (Apple silicon).
# CLAUDE.md makes this wrapper MANDATORY for every such command. macOS and Linux.
# AICompanion (tools/), Maestro (tools/) and the VXFramework web template (scripts/)
# carry the same file and share one memory budget: change the three together.
#
# USAGE
#   guarded_run.sh [options] -- <command> [args...]
#
# OPTIONS (defaults in brackets)
#   --max-rss-mb MB       kill if the command's process TREE exceeds this  [6144]
#   --kill-free PCT       kill the command if free memory falls below      [macOS 25, Linux 10]
#   --max-swap-growth MB  kill if swap used grows by more than this        [2048]
#   --exclusive           run alone: refuse if anything heavy runs, and make every
#                         other guarded command refuse until this one ends
#   --wait S              when refused, try again for S seconds instead of giving up  [0]
#                         (see WAITING). Longer than the caller's own time limit is no use
#   --interval S          sampling period in seconds                       [2]
#   --check               only decide: exit 0 if the command could start now, 3 if
#                         not. Runs and reserves nothing. For a hook that vets commands
#                         started without the guard, so that it has no rule of its own
#   --min-free PCT        accepted for older callers, no effect: see STARTING
#
# STARTING
#   Refused when the kernel reports critical memory pressure, or a warning with less
#   than WARN_MB available. The warning alone is common with browsers and IDEs open.
#   Also refused below --kill-free, where the command would be killed at once.
#
# RUNNING SEVERAL COMMANDS AT ONCE
#   A busy CPU only slows things down; memory is what freezes the machine. So the
#   guard budgets memory and ignores CPU load. Each guarded command reserves memory in a
#   per-user registry. When something heavy already runs, a new command starts only if
#     available memory - what the others may still claim - its own reservation
#   leaves KEEP_MB. Alone, no budget applies.
#   Three cases are refused whatever the memory:
#   - an exclusive command next to anything heavy. Besides --exclusive, classify()
#     recognises model tools, benches, replays, python scripts, `cargo run` and
#     the real-time conversation tests when they are named (a busy CPU falsifies their
#     timings). A whole suite is not exclusive: it would hold every project for its duration.
#     Nor do the other files given to `flutter test` or `dart test` count: a manual_* test is
#     skipped without --run-skipped, and one bench or replay among 200 files is a test like
#     the others. A test that measures time asks for --exclusive;
#   - anything next to an exclusive command, or next to a running local model
#     (llama-*, whisper*, ollama, mlx_lm, vllm);
#   - two builds in the same project folder: `flutter test`, `flutter build`,
#     xcodebuild and build scripts rewrite the same build/ files. cargo (which locks
#     its own target), dart test, jest, vitest, tsc, eslint, go, pytest and the npm
#     scripts test, lint and typecheck are not concerned. `npm --prefix back` works in
#     back/: it does not meet a build of front/.
#   None of the three outlives the work it protects: see NOTHING BLOCKS FOR EVER.
#   A guard started by a guarded command is covered by the reservation above it.
#
# WAITING
#   With --wait, a refused command is decided again every WAIT_STEP_S until it may start or
#   its time is up; then it is refused like any other. Use it instead of a loop around the
#   guard or around --check, where another command can start between the answer and the run.
#   Meanwhile it reserves nothing and holds nobody: whatever fits starts, in no set order. A
#   large command among many small ones may therefore wait until its time is up. What time
#   does not change (monitoring or registry unusable, a wrong nesting) is refused at once.
#
# RESERVATIONS
#   What a command reserves is an estimate; --max-rss-mb is its limit. The estimate is:
#   - its known peak plus a quarter, at least 2048 MB (a small rebuild says little about a
#     full one). The guard notes the peak of every command that succeeds, or that it kills
#     for its RSS. Known peak, over the last 30 days: the highest of the same command in the
#     same folder, else the median of 3 or more that differ only by the files they name (one
#     giant run would otherwise weigh on every small one; 98 % of 253 runs fitted);
#   - else --max-rss-mb when it is given;
#   - else GUESS_MB, more than what five runs out of six needed (466 runs, 2026-12-24).
#   Never more than the limit. A command that outgrows its reservation gets a quarter more
#   than it holds, up to its limit. Without --max-rss-mb it is killed there if others run
#   and less than KEEP_MB is available: it took what nobody expected.
#   A heavy command started without this guard counts for FOREIGN_CAP_MB: survey()
#   recognises Flutter, cargo, Xcode, Gradle, jest, vitest, tsc and web builds.
#   Peaks are kept in ~/.cache/guarded_run/peaks, as checksums: no command line there.
#
# NOTHING BLOCKS FOR EVER
#   - Commands started together are decided one after the other: those that fit start, the
#     others are refused (or wait, see WAITING). Each would otherwise count the others and all would refuse.
#   - After SETTLE_S, a command has shown what it needs: its reservation comes down to its
#     peak plus a quarter, and one started without the guard counts for what it holds.
#   - A command that has used almost no CPU for SETTLE_S (IDLE_PCT of one core) is idle: a dev
#     server or a model waiting for requests, a test that hangs. Only its memory counts
#     then: it holds neither the machine nor its project folder. It counts again as soon
#     as it works. (Outside the guard: `ps` %cpu, on Linux an average since the start.)
#   - A guard removes its reservation when it ends. One killed outright leaves it behind,
#     and its pid is given to another process later: a reservation counts only while its pid
#     belongs to a process at least as old as the file. The next start removes the dead ones.
#
# WHAT IS MEASURED
#   Available memory, for every decision to start: free, inactive, speculative and
#   purgeable pages (Linux: MemAvailable). Part of the inactive pages must be compressed
#   before reuse: the figure is generous, KEEP_MB makes up for it.
#   Pressure: the kernel's own level, 1 normal, 2 warning, 4 critical (Linux: derived
#   from /proc/pressure/memory and MemAvailable).
#   Free memory, only to kill: macOS `memory_pressure`'s "free percentage". It counts
#   the memory applications use as free (63 % shown with 14 GB of 36 available), so it
#   says nothing about the room left; it falls when the kernel and the compressor grow.
#   Linux has no such figure: the share of MemAvailable, hence a lower limit.
#   All three are machine-wide: under real pressure every guarded command is killed, not
#   only the one that caused it. They lag under swap, which is why swap growth and the
#   tree's own RSS are watched too.
#
# EXIT CODES: the command's own code when it ends by itself; 3 = refused to start
# (memory, budget, or a command it cannot run next to), after --wait if given; 90 = killed, free memory or
# critical pressure; 91 = killed, swap growth; 92 = killed, process-tree RSS;
# 93 = killed, monitoring unavailable; 143 = the guard itself was stopped, and its
# command with it.
# Every kill prints one "GUARD KILLED:" line. Unreadable monitoring refuses startup.
set -uo pipefail

OS=$(uname -s)
KILL_FREE=10; [[ "$OS" == Darwin ]] && KILL_FREE=25   # not the same figure: see WHAT IS MEASURED
MAX_SWAP_GROWTH=2048 MAX_RSS_MB=6144 INTERVAL=2
EXCLUSIVE=0 CHECK=0 WAIT_S=0
WAIT_STEP_S=5         # between two decisions of a command that waits
GUESS=1               # no explicit --max-rss-mb
GUESS_MB=3072         # reserved when neither a known peak nor --max-rss-mb says better
FOREIGN_CAP_MB=3072   # the same for a heavy command run without the guard
KEEP_MB=4096          # available memory to keep once every reservation is used up; an eighth of a small machine
WARN_MB=6144          # available memory below which a pressure warning refuses a start; a sixth of a small machine
SETTLE_S=${GUARD_SETTLE_S:-300}
LOCK_S=${GUARD_LOCK_S:-30}   # longest wait for the decisions of other commands
IDLE_PCT=5
REGISTRY=${GUARD_REGISTRY:-/tmp/guarded_run-$(id -u)}   # the GUARD_ variables are for the tests
PROC=${GUARD_PROC:-/proc}
PEAKS=${GUARD_PEAKS:-${XDG_CACHE_HOME:-${HOME:-/tmp}/.cache}/guarded_run/peaks}
while [[ $# -gt 0 ]]; do
  case "$1" in
    --min-free) echo "[guard] --min-free has no effect any more: memory pressure decides" >&2; shift 2 ;;
    --kill-free) KILL_FREE=$2; shift 2 ;;
    --max-swap-growth) MAX_SWAP_GROWTH=$2; shift 2 ;;
    --max-rss-mb) MAX_RSS_MB=$2; GUESS=0; shift 2 ;;
    --exclusive) EXCLUSIVE=1; shift ;;
    --check) CHECK=1; shift ;;
    --wait) WAIT_S=${2:-}; shift; [[ $# -eq 0 ]] || shift ;;
    --interval) INTERVAL=$2; shift 2 ;;
    --) shift; break ;;
    -h|--help) awk '/^# guarded_run.sh/ { on=1 } on { if (!/^#/) exit; print }' "$0"; exit 0 ;;
    *) echo "guarded_run: unknown option $1 (use -- before the command)" >&2; exit 2 ;;
  esac
done
[[ $# -gt 0 ]] || { echo "guarded_run: no command given" >&2; exit 2; }

valid_counter() { [[ "$1" =~ ^[0-9]+$ ]]; }
valid_counter "$MAX_RSS_MB" || { echo "guarded_run: --max-rss-mb needs a whole number of MB" >&2; exit 2; }
valid_counter "$WAIT_S" || { echo "guarded_run: --wait needs a whole number of seconds" >&2; exit 2; }
[[ $CHECK -eq 0 || $WAIT_S -eq 0 ]] || { echo "guarded_run: --check answers at once, --wait does not apply" >&2; exit 2; }
deny() { echo "GUARD REFUSED: $1" >&2; exit 3; }
# Both end decide(), which runs in a subshell, and give it their reason. The reservation goes
# first, while the lock is still held: the next command decided must not count it.
refuse() { unregister; echo "$1"; exit 3; }         # for what runs now: --wait tries again
refuse_for_good() { unregister; echo "$1"; exit 4; }   # time changes nothing

# Every probe with decimals is read in the C locale: a French one writes "11026,25M".
# The command keeps its own.
free_pct() {
  if command -v memory_pressure >/dev/null 2>&1; then
    memory_pressure 2>/dev/null | awk '/free percentage/{gsub("%","",$5); print $5}'
  else
    awk '/MemTotal/{t=$2} /MemAvailable/{a=$2} END{if(t) printf "%d", a*100/t}' "$PROC/meminfo"
  fi
}
total_mb() {
  if [[ "$OS" == Darwin ]]; then echo $(( $(sysctl -n hw.memsize) / 1048576 ))
  else awk '/^MemTotal:/ {printf "%d", $2/1024; ok=1} END {exit !ok}' "$PROC/meminfo"; fi
}
available_mb() {
  if [[ "$OS" == Darwin ]]; then
    vm_stat | awk '/page size of/ {page=$8}
      /^Pages (free|inactive|speculative|purgeable):/ {gsub("[.]", "", $NF); pages+=$NF; n++}
      END {if (!page || n != 4) exit 1; printf "%d", pages*page/1048576}'
  else
    awk '/^MemAvailable:/ {printf "%d", $2/1024; ok=1} END {exit !ok}' "$PROC/meminfo"
  fi
}
# Linux has no level: 10 % of the last 10 s stalled on memory, for every task (full) or
# for some, is critical or a warning; so is less than 5 % or 10 % of memory available.
pressure_level() {
  if [[ "$OS" == Darwin ]]; then
    sysctl -n kern.memorystatus_vm_pressure_level
  else
    { cat "$PROC/meminfo"; cat "$PROC/pressure/memory" 2>/dev/null || true; } | LC_ALL=C awk '
      /^MemTotal:/ {total=$2} /^MemAvailable:/ {free=$2; ok=1}
      /^(some|full) / {split($2, avg10, "="); stalled[$1]=avg10[2]+0}
      END { if (!total || !ok) exit 1
        share=free*100/total
        level=1
        if (stalled["some"] >= 10 || share < 10) level=2
        if (stalled["full"] >= 10 || share < 5) level=4
        print level }'
  fi
}
swap_used_mb() {
  if [[ "$OS" == Darwin ]]; then
    LC_ALL=C sysctl -n vm.swapusage | LC_ALL=C awk '$6 ~ /^[0-9.]+M$/ {gsub("M","",$6); printf "%d", $6; ok=1} END{if(!ok) exit 1}'
  else
    awk '/SwapTotal/{t=$2; total=1} /SwapFree/{f=$2; free=1} END{if(total && free) printf "%d", (t-f)/1024; else exit 1}' "$PROC/meminfo"
  fi
}
# `ps` durations, [[dd-]hh:]mm:ss with or without decimals, for the awk programs below.
DURATION='function seconds(text,   part, n) {
  n=split(text, part, /[-:]/)
  return part[n] + 60*part[n-1] + (n > 2 ? 3600*part[n-2] : 0) + (n > 3 ? 86400*part[n-3] : 0) }'
# Sums over $1 and all its descendants, from one `ps` snapshot: RSS (MB) and CPU time (s).
tree_usage() {
  LC_ALL=C ps -axo pid=,ppid=,rss=,time= | LC_ALL=C awk -v root="$1" "$DURATION"'
    { ppid[$1]=$2; rss[$1]=$3; cpu[$1]=seconds($4) }
    END {
      inTree[root]=1; changed=1
      while (changed) { changed=0
        for (p in ppid) if (!(p in inTree) && (ppid[p] in inTree)) { inTree[p]=1; changed=1 } }
      for (p in inTree) { s+=rss[p]; t+=cpu[p] }
      printf "%d %d\n", s/1024, t }'
}

# Sets EXCLUSIVE (must run alone), BUILDS (writes the project's build folder) and
# HERE (that project's folder) from the command. An unknown command is assumed to build.
BUILDS=1
HERE=$(pwd -P)
ALONE='manual_(verify|measure|bench)|--run-skipped|smoke_test|voice_sessions/|replay_|_replay|[^a-z]bench|[ /](audiveris|homr)(-run)? '
MANUAL_RUN=' --run-skipped | (--tags|-t)[ =][^ ]*manual_'
REALTIME='conversation_scenarios_(core_shadow_)?test|conversation_scenarios_fake_test'
NO_PARITY='conversation_scenarios_fake_test.*exclude-tags[ =]parity|exclude-tags[ =]parity.*conversation_scenarios_fake_test'
PY_TESTS=' -m (pytest|unittest) '
RUNNER_WORD='^(exec|run|dlx|--|-y|-s|--silent|--no-install)$'
classify() {
  while [[ $# -gt 1 && ( "$1" == env || "$1" == *=* ) ]]; do shift; done
  # A package runner: what it runs is what counts (`npm --prefix back run test:x`).
  case "$1" in npm|npx|pnpm|yarn|bunx)
    shift
    while [[ $# -gt 1 ]]; do
      if [[ "$1" == --prefix && $# -gt 2 ]]; then HERE=$(cd "$2" 2>/dev/null && pwd -P); shift 2
      elif [[ "$1" =~ $RUNNER_WORD ]]; then shift; else break; fi
    done ;;
  esac
  local tool=${1:-} line=" $* "
  if [[ "${tool##*/}" =~ ^(flutter|dart)$ && "$line" == *" test "* ]]; then
    [[ "$line" =~ $MANUAL_RUN ]] && EXCLUSIVE=1
  elif [[ "$line" =~ $ALONE ]]; then EXCLUSIVE=1; fi
  [[ "$line" =~ $REALTIME && ! "$line" =~ $NO_PARITY ]] && EXCLUSIVE=1
  case "${tool##*/}" in
    cargo) BUILDS=0; [[ "$line" == *" run "* ]] && EXCLUSIVE=1 ;;
    jest|vitest|tsc|eslint|test|test:*|lint|lint:*|typecheck|typecheck:*|go|pytest) BUILDS=0 ;;
    dart) [[ "${2:-}" == test || "${2:-}" == analyze ]] && BUILDS=0 ;;
    llama-*|whisper*|ollama|mlx_lm*|vllm|lms) EXCLUSIVE=1 ;;
    # A python script here is an export, a bench or a sidecar: its GPU memory may
    # not even show in the RSS the budget relies on.
    [Pp]ython*) if [[ "$line" =~ $PY_TESTS ]]; then BUILDS=0; else EXCLUSIVE=1; fi ;;
  esac
  return 0
}
checksum() { printf '%s\n%s' "$HERE" "$1" | cksum | tr ' ' -; }
# Prints two keys for a command: itself, and itself whatever the files it names.
peak_keys() {
  local tool=${1##*/} arg similar="" exact="$*"
  shift
  for arg in "$@"; do
    [[ "$arg" == */* || "$arg" == *.* ]] && arg="<files>"
    [[ "$arg" == "<files>" && "$similar" == *"<files> " ]] || similar+="$arg "
  done
  echo "$(checksum "$exact") $(checksum "$tool $similar")"
}
# The known peak (MB) of a command from its two keys, 0 when there is none. One line of the
# file per run: epoch, both keys, peak.
known_peak() {
  [[ -r "$PEAKS" ]] || { echo 0; return; }
  LC_ALL=C sort -n -k4,4 "$PEAKS" | awk -v since="$(($(date +%s) - 30*86400))" -v exact="$1" -v similar="$2" '
    NF != 4 || $1 < since || $4 !~ /^[0-9]+$/ {next}
    $2 == exact {same=$4}
    $3 == similar {like[m++]=$4}
    END {print (same ? same : m >= 3 ? like[int(m/2)] : 0)+0}'
}
# What to reserve for a peak, 0 without one.
enough_for() {
  local mb=$(( ($1*5/4 + 99) / 100 * 100 ))
  [[ $1 -eq 0 ]] && mb=0 || { [[ $mb -ge 2048 ]] || mb=2048; }
  echo "$mb"
}
# Never makes a command fail: without a usable file, nothing is known, that is all.
note_peak() {
  [[ $1 -gt 0 ]] || return 0
  mkdir -p -m 700 "${PEAKS%/*}" 2>/dev/null
  { echo "$(date +%s) $KEYS $1" >>"$PEAKS"; } 2>/dev/null || return 0
  [[ $(wc -l <"$PEAKS") -le 4000 ]] || { tail -n 2000 "$PEAKS" >"$PEAKS.$$" && mv -f "$PEAKS.$$" "$PEAKS"; }
}

# Reads one `ps` snapshot against the registered reservations ($1, "pid:time written") and prints:
#   P pid                      a registered guard this one runs under
#   R pid rss_mb               another registered guard, with the RSS of its tree
#   F pid rss_mb state kind .. a heavy command outside any registered guard: new, settled or idle
#   D pid                      a registered guard that is gone
# A reservation ends with its guard, however it ended: a file whose pid is gone, or now
# belongs to a process started after it was written, is inert. `now` is read before `ps`
# and 2 s allow for the rounding: a doubt keeps the reservation.
# Heavy commands are recognised by their EXECUTABLE: a shell that merely has
# "cargo test" in its command line (a waiting loop, a grep) is not one.
survey() {
  local now
  now=$(date +%s)
  LC_ALL=C ps -axo pid=,ppid=,rss=,etime=,pcpu=,args= |
    LC_ALL=C awk -v guards="$1" -v self="$$" -v now="$now" -v settle="$SETTLE_S" -v quiet="$IDLE_PCT" "$DURATION"'
    function heavy(exe, line) {
      sub(/^.*\//, "", exe)
      if (exe ~ /^(llama-|whisper|mlx_lm|vllm)/ || (exe ~ /^[Pp]ython/ && line ~ /llama-|whisper|mlx_lm|vllm/)) return "model"
      if (exe == "ollama" && line ~ / runner( |$)/) return "model"
      if (exe ~ /^(flutter_tester|xcodebuild|ninja)$/) return "build"
      if (exe ~ /^dart/ && line ~ /flutter_tools\.snapshot( -[^ ]+)* (test|build)( |$)/) return "build"
      if (exe == "java" && line ~ /GradleWrapperMain/) return "build"
      if (exe == "node" && line ~ /\/(nest|vite|next|webpack|turbo)(\.[cm]?js)? build( |$)/) return "build"
      if (exe == "node" && line ~ /\/(jest|vitest|tsc|tsgo)(\.[cm]?js)?( |$)|\(vitest/) return "other"
      if (exe ~ /^(rustc|clippy-driver)$/) return "other"
      if (exe == "cargo" && line ~ / (build|test|run|bench|check|clippy|nextest)( |$)/) return "other"
      return ""
    }
    { line=$0; sub(/^ *[0-9]+ +[0-9]+ +[0-9]+ +[-0-9:]+ +[0-9.]+ */, "", line)
      parent[$1]=$2; rss[$1]=$3; started[$1]=now-seconds($4); cpu[$1]=$5; args[$1]=line; kind[$1]=heavy($6, line) }
    END {
      n=split(guards, g, " ")
      for (i=1; i<=n; i++) {
        split(g[i], file, ":")
        if (!(file[1] in args)) print "D", file[1]
        else if (args[file[1]] ~ /guarded_run/ && started[file[1]] <= file[2]+2) live[file[1]]=1
      }
      for (q=self; (q in parent) && d++ < 200; q=parent[q]) above[q]=1
      for (p in parent) {
        owner=""; top=""; d=0
        for (q=p; (q in parent) && d++ < 200; q=parent[q]) {
          if (q in live) { owner=q; break }
          if (kind[q] != "" && !(q in above)) top=q
        }
        if (owner != "") held[owner]+=rss[p]; else if (top != "") { loose[top]+=rss[p]; busy[top]+=cpu[p] }
      }
      for (p in live) if (p != self) print ((p in above) ? "P" : "R"), p, int(held[p]/1024)
      for (p in loose) {
        label=args[p]; sub(/^.*flutter_tools\.snapshot/, "flutter", label)
        state=(now-started[p] < settle) ? "new" : (busy[p] < quiet) ? "idle" : "settled"
        print "F", p, int(loose[p]/1024), state, kind[p], substr(label, 1, 160)
      }
    }'
}

# Prints "pid:time written" for each file of the registry. One that disappears meanwhile
# belonged to a guard that has just ended.
registered() {
  local format=(-f '%m %N') written file
  stat -c %Y / >/dev/null 2>&1 && format=(-c '%Y %n')   # GNU
  stat "${format[@]}" "$REGISTRY"/* 2>/dev/null | while read -r written file; do
    valid_counter "${file##*/}" && printf '%s:%s ' "${file##*/}" "$written"
  done
  return 0
}
process_cwd() {
  if [[ -e "/proc/$1/cwd" ]]; then readlink "/proc/$1/cwd"; else
    lsof -a -p "$1" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p'
  fi
}
# True when one folder contains the other, or when one of them is unknown.
same_project() { [[ -z "$1" || -z "$2" || "$1/" == "$2/"* || "$2/" == "$1/"* ]]; }

# Refuses if this command cannot run next to one that is running, and adds what
# that one may still claim to `promised`.
# Arguments: reservation, exclusive, builds, folder, current RSS, label, "idle" or not.
promised=0 others=0
weigh() {
  others=$((others + 1))
  [[ $5 -ge $1 ]] || promised=$((promised + $1 - $5))
  [[ "$7" != idle ]] || return 0
  [[ $EXCLUSIVE -eq 0 ]] || refuse "this command must run alone, and this one is running: $6"
  [[ $2 -eq 0 ]] || refuse "a command that must stay alone is running: $6"
  if [[ $BUILDS -eq 1 && $3 -eq 1 ]] && same_project "$HERE" "$4"; then
    refuse "another build or test uses the same project folder: $6"
  fi
}
weigh_reservation() {   # guard pid, current RSS
  local claim alone builds folder label state=""
  # Without `!`: bash does not apply it when the file cannot be opened.
  if { read -r claim alone builds folder && IFS= read -r label && { read -r state || true; }; } 2>/dev/null <"$REGISTRY/$1"; then
    weigh "$claim" "$alone" "$builds" "$folder" "$2" "$label (guard pid $1)" "$state"
  elif [[ -e "$REGISTRY/$1" ]]; then
    refuse "the reservation of guard $1 is unreadable"
  fi   # else that guard ended since the snapshot
}
weigh_foreign() {       # pid, current RSS, state, kind, command line
  local claim=$FOREIGN_CAP_MB alone=0 builds=0 folder=""
  [[ "$3" == new ]] || claim=$2
  [[ "$4" == model ]] && alone=1
  [[ "$4" == build ]] && builds=1 && folder=$(process_cwd "$1")
  weigh "$claim" "$alone" "$builds" "$folder" "$2" "$5 (pid $1, outside this guard)" "$3"
}

own_registry() { [[ -d "$REGISTRY" && ! -L "$REGISTRY" && -O "$REGISTRY" ]]; }

# Waits until no other command is being decided, and keeps the others waiting until the end of
# decide(), a subshell: the kernel frees the lock however its holder ends, and the command,
# started later, does not inherit it. Without the
# lock (neither flock nor perl, or LOCK_S elapsed) the decision goes on: register() keeps it
# safe. --check creates nothing, and waits little: a hook has a few seconds to answer.
take_turn() {
  local patience=$LOCK_S
  if [[ $CHECK -eq 0 ]]; then mkdir -p -m 700 "$REGISTRY" 2>/dev/null
  elif [[ $patience -gt 3 ]]; then patience=3; fi
  own_registry && { : >>"$REGISTRY/.lock"; } 2>/dev/null || return 0
  exec 213>>"$REGISTRY/.lock"
  if command -v flock >/dev/null 2>&1; then flock -w "$patience" 213
  else perl -e 'open(my $lock, ">>&=", 213) or exit 1; alarm shift; flock($lock, 2) or exit 1' "$patience"; fi 2>/dev/null
  return 0
}

# Publishes this command's reservation, then its changes: CLAIM_MB and STATE. Registering
# BEFORE looking at the others is what makes two simultaneous starts safe even without the
# lock of take_turn(): at least one sees the other (both may then refuse).
register() {
  local label="$*" draft="$REGISTRY/.$$.draft"
  label=${label//$'\n'/ }
  mkdir -p -m 700 "$REGISTRY" 2>/dev/null
  own_registry &&
    printf '%s %s %s %s\n%s\n%s\n' "$CLAIM_MB" "$EXCLUSIVE" "$BUILDS" "$HERE" "${label:0:160}" "$STATE" 2>/dev/null >"$draft" &&
    mv -f "$draft" "$REGISTRY/$$"
}
# Whatever way this guard ends, except being killed outright: see survey().
unregister() { [[ $CHECK -eq 1 ]] || ! own_registry || rm -f "$REGISTRY/$$" "$REGISTRY/.$$.draft"; }

# What a budget refusal advises, from what this command needed before.
advice() {
  if [[ $known -eq 0 ]]; then echo "Wait, or give a lower --max-rss-mb if this command really needs less."
  else echo "Wait: it peaks around $known MB, this reservation is not too large."; fi
}

# Decides whether the command may start next to what already runs.
admit() {
  local table tag p rss state kind rest above alone left
  table=$(survey "$(registered)") || refuse_for_good "process monitoring is unavailable"
  above=$(awk '$1 == "P" {print $2; exit}' <<<"$table")
  if [[ -n "$above" ]]; then
    read -r rest alone rest <"$REGISTRY/$above" || refuse_for_good "the reservation of guard $above is unreadable"
    [[ $EXCLUSIVE -eq 0 || "$alone" == 1 ]] ||
      refuse_for_good "this command must run alone: give --exclusive to the guard around it (pid $above)"
    return 0
  fi
  take_turn
  [[ $CHECK -eq 1 ]] || register "$@" || refuse_for_good "the reservation registry $REGISTRY is not usable"
  table=$(survey "$(registered)") || refuse_for_good "process monitoring is unavailable"
  while read -r tag p rss state kind rest; do
    case "$tag" in
      R) weigh_reservation "$p" "$rss" ;;
      F) weigh_foreign "$p" "$rss" "$state" "$kind" "$rest" ;;
      D) rm -f "$REGISTRY/$p" "$REGISTRY/.$p.draft" ;;
    esac
  done <<<"$table"
  [[ $others -gt 0 ]] || return 0
  # Read after the trees' RSS: memory taken in between is counted twice, never missed.
  available=$(available_mb) && valid_counter "$available" || refuse_for_good "memory monitoring is unavailable"
  left=$((available - promised - CLAIM_MB))
  [[ $left -ge $KEEP_MB ]] || refuse "memory budget: $available MB available - $promised MB more for $others running command(s) - $CLAIM_MB MB for this one leaves $left MB, under the $KEEP_MB MB to keep. $(advice)"
}

# The command holds $1 MB, more than it reserved: the reservation follows. Fails when nobody
# expected that much and the memory runs short for the others.
outgrown() {
  local left table
  CLAIM_MB=$(( $1*5/4 < MAX_RSS_MB ? $1*5/4 : MAX_RSS_MB ))
  register "${COMMAND[@]}"
  [[ $GUESS -eq 1 ]] && left=$(available_mb) && valid_counter "$left" && [[ $left -lt $KEEP_MB ]] || return 0
  table=$(survey "$(registered)") && ! grep -q '^[RF]' <<<"$table"
}

# Called with the RSS and CPU time of the tree at each sample: publishes the reservation
# again once the command has settled, and when it becomes idle or works again.
follow() {
  local now=$SECONDS state=$STATE claim=$CLAIM_MB enough
  if [[ $2 -lt $cpu_mark || $(( ($2 - cpu_mark)*100 )) -gt $((SETTLE_S*IDLE_PCT)) ]]; then
    state="" cpu_mark=$2 quiet_since=$now
  elif [[ $((now - quiet_since)) -ge $SETTLE_S ]]; then
    state=idle cpu_mark=$2 quiet_since=$now
  fi
  if [[ $settled -eq 0 && $((now - began)) -ge $SETTLE_S ]]; then
    settled=1 enough=$(enough_for "$peak")
    [[ $enough -eq 0 || $enough -ge $claim ]] || claim=$enough
  fi
  [[ "$state" != "$STATE" || $claim -ne $CLAIM_MB ]] || return 0
  STATE=$state CLAIM_MB=$claim
  register "${COMMAND[@]}"
}

# One whole decision, run in a subshell that refuse() leaves. Prints the reason of a refusal,
# or what the guard needs next: other commands, available MB, free %, swap MB.
# A sandbox may hide ps or sysctl while other counters remain readable. Never
# interpret an unavailable measurement as zero usage or abundant free memory.
decide() {
  if ! f=$(free_pct) || ! valid_counter "$f" ||
     ! s0=$(swap_used_mb) || ! valid_counter "$s0" ||
     ! available=$(available_mb) || ! valid_counter "$available" ||
     ! pressure=$(pressure_level) || ! valid_counter "$pressure" ||
     ! ps -axo pid=,ppid=,rss= >/dev/null; then
    refuse_for_good "memory or process monitoring is unavailable — not starting"
  fi
  [[ "$pressure" -lt 4 ]] || refuse "critical memory pressure — not starting: $*"
  [[ "$pressure" -lt 2 || "$available" -ge "$WARN_MB" ]] ||
    refuse "memory pressure warning with $available MB available, under $WARN_MB MB — not starting: $*"
  [[ "$f" -ge "$KILL_FREE" ]] || refuse "free memory ${f}% < ${KILL_FREE}%, the command would be killed at once — not starting: $*"
  admit "$@"
  echo "$others $available $f $s0"
}
# Decides until the command may start, for as long as --wait allows, and sets what decide() found.
obtain() {
  local verdict code step waited="" began=$SECONDS
  while true; do
    verdict=$(decide "$@") && break
    code=$?
    # SECONDS counts whole seconds: `-gt` never gives up before the time asked.
    if [[ $code -ne 3 || $WAIT_S -eq 0 || $((SECONDS - began)) -gt $WAIT_S ]]; then
      [[ $code -ne 3 || $WAIT_S -gt 0 || $CHECK -eq 1 ]] || waited=" [--wait <seconds> would let it wait for its turn]"
      deny "$verdict$waited"
    fi
    [[ -n "$waited" ]] || echo "[guard] waiting, for $WAIT_S s at most: $verdict" >&2
    # In short steps: bash runs a trap between two.
    for ((step=0; step < WAIT_STEP_S*5; step++)); do sleep 0.2; done
    waited=" (after $((SECONDS - began)) s of waiting)"
  done
  read -r others available f s0 <<<"$verdict"
}

total=$(total_mb) && valid_counter "$total" || deny "memory monitoring is unavailable — not starting"
[[ $((total/8)) -ge $KEEP_MB ]] || KEEP_MB=$((total/8))
[[ $((total/6)) -ge $WARN_MB ]] || WARN_MB=$((total/6))

pid=""
# Ends as soon as the command is gone: whoever stops this guard may kill it outright a few
# seconds later, before it has removed its reservation.
kill_tree() {
  local tries=0
  kill -TERM -"$pid" 2>/dev/null
  while [[ $tries -lt 30 ]] && kill -0 -"$pid" 2>/dev/null; do sleep 0.1; tries=$((tries + 1)); done
  kill -KILL -"$pid" 2>/dev/null
}
# Waits one sampling period, in short steps: bash runs a trap, and sees the command end, between two.
STEPS=$(LC_ALL=C awk -v s="$INTERVAL" 'BEGIN {n=int(s*5); print (n < 1 ? 1 : n)}')
pause() {
  local step
  for ((step=0; step < STEPS; step++)); do
    kill -0 "$pid" 2>/dev/null || return 0
    sleep 0.2
  done
}
# The command has its own process group: stopping the guard alone would leave it
# running unwatched, with its reservation gone.
stopped() {
  if [[ -n "$pid" ]]; then echo "[guard] stopped, stopping the command too" >&2; kill_tree; fi
  exit 143
}
trap stopped INT TERM HUP
trap unregister EXIT
classify "$@"
KEYS=$(peak_keys "$@")
known=$(known_peak $KEYS)
valid_counter "$known" || known=0
CLAIM_MB=$(enough_for "$known")
[[ $CLAIM_MB -gt 0 ]] || { [[ $GUESS -eq 1 ]] && CLAIM_MB=$GUESS_MB || CLAIM_MB=$MAX_RSS_MB; }
[[ $CLAIM_MB -le $MAX_RSS_MB ]] || CLAIM_MB=$MAX_RSS_MB
STATE=""              # "idle" once the command has stopped working: see follow()
COMMAND=("$@")
obtain "$@"
[[ $CHECK -eq 0 ]] || exit 0
mode="next to $others other(s)"; [[ $EXCLUSIVE -eq 1 ]] && mode="alone"
echo "[guard] start (${available} MB available, free ${f}%, swap ${s0} MB, $mode, $CLAIM_MB MB reserved, caps: critical pressure free<${KILL_FREE}% swap+${MAX_SWAP_GROWTH}MB rss>${MAX_RSS_MB}MB): $*" >&2

set -m   # the command gets its own process group, killable as a whole
"$@" &
pid=$!
set +m
low=$f peak=0 reason="" code=0
began=$SECONDS quiet_since=$SECONDS cpu_mark=0 settled=0
while kill -0 "$pid" 2>/dev/null; do
  pause
  kill -0 "$pid" 2>/dev/null || break
  if ! f=$(free_pct) || ! valid_counter "$f" ||
     ! pressure=$(pressure_level) || ! valid_counter "$pressure" ||
     ! usage=$(tree_usage "$pid") || ! read -r r cpu <<<"$usage" || ! valid_counter "$r" || ! valid_counter "$cpu" ||
     ! current_swap=$(swap_used_mb) || ! valid_counter "$current_swap"; then
    reason="memory or process monitoring became unavailable"; code=93
  else
    [[ "$f" -lt "$low" ]] && low=$f
    [[ "$r" -gt "$peak" ]] && peak=$r
    g=$(( current_swap - s0 ))
  fi
  if [[ -n "$reason" ]]; then :
  elif [[ "$pressure" -ge 4 ]]; then reason="critical memory pressure"; code=90
  elif [[ "$f" -lt "$KILL_FREE" ]]; then reason="free memory ${f}% < ${KILL_FREE}%"; code=90
  elif [[ "$g" -gt "$MAX_SWAP_GROWTH" ]]; then reason="swap grew by ${g} MB > ${MAX_SWAP_GROWTH} MB"; code=91
  elif [[ "$r" -gt "$MAX_RSS_MB" ]]; then reason="process tree RSS ${r} MB > ${MAX_RSS_MB} MB"; code=92
  elif [[ "$r" -gt "$CLAIM_MB" ]] && ! outgrown "$r"; then
    reason="process tree RSS ${r} MB, over its reservation, with less than ${KEEP_MB} MB available"; code=92
  else follow "$r" "$cpu"
  fi
  if [[ -n "$reason" ]]; then
    echo "GUARD KILLED: $reason — command: $*" >&2
    kill_tree; wait "$pid" 2>/dev/null
    [[ $code -ne 92 ]] || note_peak "$peak"
    echo "[guard] lowest free ${low}%, peak tree RSS ${peak} MB" >&2
    exit "$code"
  fi
done
wait "$pid"; rc=$?
if current_swap=$(swap_used_mb) && valid_counter "$current_swap"; then
  growth="$(( current_swap - s0 )) MB"
else
  growth="unavailable after command exit"
fi
[[ $rc -ne 0 ]] || note_peak "$peak"
echo "[guard] done rc=$rc (lowest free ${low}%, peak tree RSS ${peak} MB, swap +${growth})" >&2
exit "$rc"
