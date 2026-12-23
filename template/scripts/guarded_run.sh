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
# build, a replay, a bench, an LLM/TTS/STT smoke test) under a unified-memory guard.
# This machine's memory is unified (CPU + GPU share it): a test or build that runs
# away does not fail on its own, it swaps the whole machine to a halt.
# CLAUDE.md makes this wrapper MANDATORY for every such command.
# AICompanion (tools/), Maestro (tools/) and the VXFramework web template (scripts/)
# carry the same file and share one memory budget: change the three together.
#
# USAGE
#   guarded_run.sh [options] -- <command> [args...]
#
# OPTIONS (defaults in brackets)
#   --kill-free PCT       kill the command if free memory falls below     [25]
#   --max-swap-growth MB  kill if swap used grows by more than this       [2048]
#   --max-rss-mb MB       kill if the command's process TREE exceeds this; it is also
#                         what the command reserves [what it needed before, see KNOWN
#                         PEAKS; else 6144]
#   --exclusive           run alone: refuse if anything heavy runs, and make every
#                         other guarded command refuse until this one ends
#   --interval S          sampling period in seconds                      [2]
#   --check               only decide: exit 0 if the command could start now, 3 if
#                         not. Runs and reserves nothing. For a hook that vets commands
#                         started without the guard, so that it has no rule of its own
#   --min-free PCT        accepted for older callers, no effect: see STARTING
#
# STARTING
#   Refused when the kernel reports critical memory pressure, or a warning with less
#   than KEEP_MB [6144] available. The warning alone is common with browsers and IDEs open.
#   Also refused below --kill-free, where the command would be killed at once.
#
# RUNNING SEVERAL COMMANDS AT ONCE
#   A busy CPU only slows things down; memory is what freezes the machine. So the
#   guard budgets memory and ignores CPU load. Each guarded command reserves its
#   --max-rss-mb in a per-user registry. When something heavy already runs, a new
#   command starts only if
#     available memory - what the others may still claim - its own --max-rss-mb
#   leaves KEEP_MB. A lower, realistic --max-rss-mb therefore lets more commands run
#   together (and is enforced: over it, killed).
#   A heavy command started without this guard counts for FOREIGN_CAP_MB: survey()
#   recognises Flutter, cargo, Xcode, Gradle, jest, vitest, tsc and web builds.
#   Three cases are refused whatever the memory:
#   - an exclusive command next to anything heavy. Besides --exclusive, classify()
#     recognises model tools, benches, replays, python scripts, `cargo run` and
#     the real-time conversation tests (a busy CPU falsifies their timings);
#   - anything next to an exclusive command, or next to a running local model
#     (llama-*, whisper*, ollama, mlx_lm, vllm);
#   - two builds in the same project folder: `flutter test`, `flutter build`,
#     xcodebuild and build scripts rewrite the same build/ files. cargo (which locks
#     its own target), dart test, jest, vitest, tsc, eslint, go, pytest and the npm
#     scripts test, lint and typecheck are not concerned. `npm --prefix back` works in
#     back/: it does not meet a build of front/.
#   A guard started by a guarded command is covered by the reservation above it.
#   A guard removes its reservation when it ends. One killed outright leaves it behind,
#   and its pid is given to another process later: a reservation counts only while its pid
#   belongs to a process at least as old as the file.
#
# KNOWN PEAKS
#   The guard notes the peak of every command that succeeds, or that it kills for its RSS.
#   Known peak: the highest of the last 30 days, for the same command in the same folder,
#   else for 3 or more that differ only by the files they name. A quarter is added to it,
#   and the result is at least 2048 MB: a small rebuild says little about a full one.
#   - Without --max-rss-mb, the command reserves that, never more than 6144. It is a guess:
#     a command that outgrows it goes on with 6144 if the budget allows it, else it is
#     killed, and its new peak is noted.
#   - An explicit --max-rss-mb is a limit and stays as given; a refusal, and the last line
#     of a run that reserved too much, say what would be enough.
#   Kept in ~/.cache/guarded_run/peaks, as checksums: no command line is written there.
#
# WHAT IS MEASURED
#   Available memory, for every decision to start: free, inactive, speculative and
#   purgeable pages (Linux: MemAvailable).
#   Pressure: the kernel's own level, 1 normal, 2 warning, 4 critical (Linux: derived
#   from /proc/pressure/memory and MemAvailable).
#   Free memory, only to kill: macOS `memory_pressure`'s "free percentage". It counts
#   the memory applications use as free (63 % shown with 14 GB of 36 available), so it
#   says nothing about the room left; it falls when the kernel and the compressor grow.
#   All three are machine-wide: under real pressure every guarded command is killed, not
#   only the one that caused it. They lag under swap, which is why swap growth and the
#   tree's own RSS are watched too.
#
# EXIT CODES: the command's own code when it ends by itself; 3 = refused to start
# (memory, budget, or a command it cannot run next to); 90 = killed, free memory or
# critical pressure; 91 = killed, swap growth; 92 = killed, process-tree RSS;
# 93 = killed, monitoring unavailable; 143 = the guard itself was stopped, and its
# command with it.
# Every kill prints one "GUARD KILLED:" line. Unreadable monitoring refuses startup.
set -uo pipefail

DEFAULT_CAP_MB=6144   # reserved when neither --max-rss-mb nor a known peak says better
KILL_FREE=25 MAX_SWAP_GROWTH=2048 MAX_RSS_MB=$DEFAULT_CAP_MB INTERVAL=2
EXCLUSIVE=0 CHECK=0
GUESS=1               # no explicit --max-rss-mb: known peaks may set the reservation
KEEP_MB=6144          # available memory to keep: under a pressure warning, and once every reservation is used up
FOREIGN_CAP_MB=6144   # reservation assumed for a heavy command run without the guard
REGISTRY=${GUARD_REGISTRY:-/tmp/guarded_run-$(id -u)}   # these three variables are for the tests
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
    --interval) INTERVAL=$2; shift 2 ;;
    --) shift; break ;;
    -h|--help) awk '/^# guarded_run.sh/ { on=1 } on { if (!/^#/) exit; print }' "$0"; exit 0 ;;
    *) echo "guarded_run: unknown option $1 (use -- before the command)" >&2; exit 2 ;;
  esac
done
[[ $# -gt 0 ]] || { echo "guarded_run: no command given" >&2; exit 2; }

valid_counter() { [[ "$1" =~ ^[0-9]+$ ]]; }
valid_counter "$MAX_RSS_MB" || { echo "guarded_run: --max-rss-mb needs a whole number of MB" >&2; exit 2; }
refuse() { echo "GUARD REFUSED: $1" >&2; exit 3; }

free_pct() {
  if command -v memory_pressure >/dev/null 2>&1; then
    memory_pressure 2>/dev/null | awk '/free percentage/{gsub("%","",$5); print $5}'
  else
    awk '/MemTotal/{t=$2} /MemAvailable/{a=$2} END{if(t) printf "%d", a*100/t}' "$PROC/meminfo"
  fi
}
available_mb() {
  if [[ "$(uname -s)" == "Darwin" ]]; then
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
  if [[ "$(uname -s)" == "Darwin" ]]; then
    sysctl -n kern.memorystatus_vm_pressure_level
  else
    { cat "$PROC/meminfo"; cat "$PROC/pressure/memory" 2>/dev/null || true; } | awk '
      /^MemTotal:/ {total=$2} /^MemAvailable:/ {free=$2; ok=1}
      /^(some|full) / {split($2, avg10, "="); stalled[$1]=avg10[2]+0}
      END { if (!total || !ok) exit 1
        share=free*100/total
        print (stalled["full"] >= 10 || share < 5) ? 4 : (stalled["some"] >= 10 || share < 10) ? 2 : 1 }'
  fi
}
swap_used_mb() {
  if [[ "$(uname -s)" == "Darwin" ]]; then
    sysctl -n vm.swapusage | awk '$6 ~ /^[0-9.]+M$/ {gsub("M","",$6); printf "%d", $6; ok=1} END{if(!ok) exit 1}'
  else
    awk '/SwapTotal/{t=$2; total=1} /SwapFree/{f=$2; free=1} END{if(total && free) printf "%d", (t-f)/1024; else exit 1}' "$PROC/meminfo"
  fi
}
# Sum of RSS (MB) of $1 and all its descendants, from one `ps` snapshot.
tree_rss_mb() {
  ps -axo pid=,ppid=,rss= | awk -v root="$1" '
    { ppid[$1]=$2; rss[$1]=$3 }
    END {
      inTree[root]=1; changed=1
      while (changed) { changed=0
        for (p in ppid) if (!(p in inTree) && (ppid[p] in inTree)) { inTree[p]=1; changed=1 } }
      for (p in inTree) s+=rss[p]; printf "%d", s/1024 }'
}

# Sets EXCLUSIVE (must run alone), BUILDS (writes the project's build folder) and
# HERE (that project's folder) from the command. An unknown command is assumed to build.
BUILDS=1
HERE=$(pwd -P)
ALONE='manual_(verify|measure|bench)|--run-skipped|smoke_test|voice_sessions/|replay_|_replay|[^a-z]bench|[ /](audiveris|homr)(-run)? '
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
  [[ "$line" =~ $ALONE ]] && EXCLUSIVE=1
  [[ "$line" =~ $REALTIME && ! "$line" =~ $NO_PARITY ]] && EXCLUSIVE=1
  case "${tool##*/}" in
    cargo) BUILDS=0; [[ "$line" == *" run "* ]] && EXCLUSIVE=1 ;;
    jest|vitest|tsc|eslint|test|test:*|lint|lint:*|typecheck|typecheck:*|go|pytest) BUILDS=0 ;;
    dart) [[ "${2:-}" == test || "${2:-}" == analyze ]] && BUILDS=0 ;;
    llama-*|whisper*|ollama|mlx_lm*|vllm|lms) EXCLUSIVE=1 ;;
    # A python script here is an export, a bench or a sidecar: its GPU memory may
    # not even show in the RSS the budget relies on.
    [Pp]ython*) if [[ "$line" =~ $PY_TESTS ]]; then BUILDS=0; else EXCLUSIVE=1; fi ;;
    flutter) [[ "${2:-}" == test ]] && classify_flutter_test "$@" ;;
  esac
  return 0
}
# Without named test files, or with a folder, the real-time tests are in the run.
classify_flutter_test() {
  local arg named=0
  for arg in "$@"; do
    [[ "$arg" == *_test.dart ]] && named=1
    [[ "$arg" == */* && -d "$arg" ]] && EXCLUSIVE=1
  done
  [[ $named -eq 1 ]] || EXCLUSIVE=1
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
  awk -v since="$(($(date +%s) - 30*86400))" -v exact="$1" -v similar="$2" '
    NF != 4 || $1 < since || $4 !~ /^[0-9]+$/ {next}
    $2 == exact {n++; if ($4+0 > same) same=$4+0}
    $3 == similar {m++; if ($4+0 > like) like=$4+0}
    END {print (n ? same : m >= 3 ? like : 0)+0}' "$PEAKS"
}
# What to reserve for a known peak, 0 without one.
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
#   P pid                 a registered guard this one runs under
#   R pid rss_mb          another registered guard, with the RSS of its tree
#   F pid rss_mb kind ... a heavy command outside any registered guard
# A reservation ends with its guard, however it ended: a file whose pid is gone, or now
# belongs to a process started after it was written, is inert. `now` is read before `ps`
# and 2 s allow for the rounding: a doubt keeps the reservation.
# Heavy commands are recognised by their EXECUTABLE: a shell that merely has
# "cargo test" in its command line (a waiting loop, a grep) is not one.
survey() {
  local now
  now=$(date +%s)
  ps -axo pid=,ppid=,rss=,etime=,args= | awk -v guards="$1" -v self="$$" -v now="$now" '
    function seconds(etime,   part, n) {   # [[dd-]hh:]mm:ss
      n=split(etime, part, /[-:]/)
      return part[n] + 60*part[n-1] + (n > 2 ? 3600*part[n-2] : 0) + (n > 3 ? 86400*part[n-3] : 0)
    }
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
    { line=$0; sub(/^ *[0-9]+ +[0-9]+ +[0-9]+ +[-0-9:]+ */, "", line)
      parent[$1]=$2; rss[$1]=$3; started[$1]=now-seconds($4); args[$1]=line; kind[$1]=heavy($5, line) }
    END {
      n=split(guards, g, " ")
      for (i=1; i<=n; i++) {
        split(g[i], file, ":")
        if ((file[1] in args) && args[file[1]] ~ /guarded_run/ && started[file[1]] <= file[2]+2) live[file[1]]=1
      }
      for (q=self; (q in parent) && d++ < 200; q=parent[q]) above[q]=1
      for (p in parent) {
        owner=""; top=""; d=0
        for (q=p; (q in parent) && d++ < 200; q=parent[q]) {
          if (q in live) { owner=q; break }
          if (kind[q] != "" && !(q in above)) top=q
        }
        if (owner != "") held[owner]+=rss[p]; else if (top != "") loose[top]+=rss[p]
      }
      for (p in live) if (p != self) print ((p in above) ? "P" : "R"), p, int(held[p]/1024)
      for (p in loose) {
        label=args[p]; sub(/^.*flutter_tools\.snapshot/, "flutter", label)
        print "F", p, int(loose[p]/1024), kind[p], substr(label, 1, 160)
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
# Arguments: cap, exclusive, builds, folder, current RSS, label.
promised=0 others=0
weigh() {
  others=$((others + 1))
  [[ $EXCLUSIVE -eq 0 ]] || refuse "this command must run alone, and this one is running: $6"
  [[ $2 -eq 0 ]] || refuse "a command that must stay alone is running: $6"
  if [[ $BUILDS -eq 1 && $3 -eq 1 ]] && same_project "$HERE" "$4"; then
    refuse "another build or test uses the same project folder: $6"
  fi
  [[ $5 -ge $1 ]] || promised=$((promised + $1 - $5))
}
weigh_reservation() {   # guard pid, current RSS
  local cap alone builds folder label
  # Without `!`: bash does not apply it when the file cannot be opened.
  if { read -r cap alone builds folder && IFS= read -r label; } 2>/dev/null <"$REGISTRY/$1"; then
    weigh "$cap" "$alone" "$builds" "$folder" "$2" "$label (guard pid $1)"
  elif [[ -e "$REGISTRY/$1" ]]; then
    refuse "the reservation of guard $1 is unreadable"
  fi   # else that guard ended since the snapshot
}
weigh_foreign() {       # pid, current RSS, kind, command line
  local alone=0 builds=0 folder=""
  [[ "$3" == model ]] && alone=1
  [[ "$3" == build ]] && builds=1 && folder=$(process_cwd "$1")
  weigh "$FOREIGN_CAP_MB" "$alone" "$builds" "$folder" "$2" "$4 (pid $1, outside this guard)"
}

# Publishes this command's reservation. Registering BEFORE looking at the others is
# what makes two simultaneous starts safe without a lock: at least one sees the
# other (both may then refuse; a later retry settles it).
register() {
  local label="$*" draft="$REGISTRY/.$$.draft"
  label=${label//$'\n'/ }
  mkdir -p -m 700 "$REGISTRY" 2>/dev/null
  [[ -d "$REGISTRY" && ! -L "$REGISTRY" && -O "$REGISTRY" ]] && REGISTERED=1 &&
    printf '%s %s %s %s\n%s\n' "$MAX_RSS_MB" "$EXCLUSIVE" "$BUILDS" "$HERE" "${label:0:160}" 2>/dev/null >"$draft" &&
    mv -f "$draft" "$REGISTRY/$$" || refuse "the reservation registry $REGISTRY is not usable"
}
# Whatever way this guard ends, except being killed outright: see survey().
REGISTERED=0
unregister() { [[ $REGISTERED -eq 0 ]] || rm -f "$REGISTRY/$$" "$REGISTRY/.$$.draft"; }

# What a budget refusal advises, from what this command needed before.
advice() {
  if [[ $enough -eq 0 ]]; then echo "Wait, or lower --max-rss-mb if this command really needs less."
  elif [[ $enough -lt $MAX_RSS_MB ]]; then echo "It peaked at $known MB before: --max-rss-mb $enough is enough."
  else echo "Wait: it peaked at $known MB before, this reservation is not too large."; fi
}

# Decides whether the command may start next to what already runs.
admit() {
  local table tag p rss kind rest above alone left
  table=$(survey "$(registered)") || refuse "process monitoring is unavailable"
  above=$(awk '$1 == "P" {print $2; exit}' <<<"$table")
  if [[ -n "$above" ]]; then
    read -r rest alone rest <"$REGISTRY/$above" || refuse "the reservation of guard $above is unreadable"
    [[ $EXCLUSIVE -eq 0 || "$alone" == 1 ]] ||
      refuse "this command must run alone: give --exclusive to the guard around it (pid $above)"
    return 0
  fi
  [[ $CHECK -eq 1 ]] || register "$@"
  table=$(survey "$(registered)") || refuse "process monitoring is unavailable"
  while read -r tag p rss rest; do
    case "$tag" in
      R) weigh_reservation "$p" "$rss" ;;
      F) kind=${rest%% *}; weigh_foreign "$p" "$rss" "$kind" "${rest#* }" ;;
    esac
  done <<<"$table"
  [[ $others -gt 0 ]] || return 0
  # Read after the trees' RSS: memory taken in between is counted twice, never missed.
  available=$(available_mb) && valid_counter "$available" || refuse "memory monitoring is unavailable"
  left=$((available - promised - MAX_RSS_MB))
  [[ $left -ge $KEEP_MB ]] || refuse "memory budget: $available MB available - $promised MB reserved by $others running command(s) - $MAX_RSS_MB MB for this one leaves $left MB, under the $KEEP_MB MB to keep. $(advice)"
}

# The command holds $1 MB, more than it reserved. When that was a guess, it gets the default
# reservation if the budget allows it: `admit` decides as for a start, less the memory held.
outgrown() {
  local held=$1; shift
  [[ $GUESS -eq 1 && $held -le $DEFAULT_CAP_MB ]] || return 0
  GUESS=0
  ( MAX_RSS_MB=$DEFAULT_CAP_MB promised=$((-held)); admit "$@" ) 2>/dev/null || return 0
  echo "[guard] $held MB, over the $MAX_RSS_MB MB expected from past runs: $DEFAULT_CAP_MB MB reserved instead" >&2
  MAX_RSS_MB=$DEFAULT_CAP_MB
  return 1
}

# A sandbox may hide ps or sysctl while other counters remain readable. Never
# interpret an unavailable measurement as zero usage or abundant free memory.
if ! f=$(free_pct) || ! valid_counter "$f" ||
   ! s0=$(swap_used_mb) || ! valid_counter "$s0" ||
   ! available=$(available_mb) || ! valid_counter "$available" ||
   ! pressure=$(pressure_level) || ! valid_counter "$pressure" ||
   ! ps -axo pid=,ppid=,rss= >/dev/null; then
  refuse "memory or process monitoring is unavailable — not starting"
fi
[[ "$pressure" -lt 4 ]] || refuse "critical memory pressure — not starting: $*"
[[ "$pressure" -lt 2 || "$available" -ge "$KEEP_MB" ]] ||
  refuse "memory pressure warning with $available MB available, under $KEEP_MB MB — not starting: $*"
[[ "$f" -ge "$KILL_FREE" ]] || refuse "free memory ${f}% < ${KILL_FREE}%, the command would be killed at once — not starting: $*"

pid=""
kill_tree() {
  kill -TERM -"$pid" 2>/dev/null; sleep 3; kill -KILL -"$pid" 2>/dev/null
}
# The command has its own process group: stopping the guard alone would leave it
# running unwatched, with its reservation gone.
stopped() {
  if [[ -n "$pid" ]]; then echo "[guard] stopped, stopping the command too" >&2; kill_tree; fi
  exit 143
}
trap stopped INT TERM HUP
trap unregister EXIT   # set here, not in register(): outgrown() calls that one from a subshell
classify "$@"
KEYS=$(peak_keys "$@")
known=$(known_peak $KEYS)
valid_counter "$known" || known=0
enough=$(enough_for "$known")
if [[ $GUESS -eq 1 && $enough -gt 0 && $enough -lt $DEFAULT_CAP_MB ]]; then MAX_RSS_MB=$enough; else GUESS=0; fi
admit "$@"
[[ $CHECK -eq 0 ]] || exit 0
mode="next to $others other(s)"; [[ $EXCLUSIVE -eq 1 ]] && mode="alone"
echo "[guard] start (${available} MB available, free ${f}%, swap ${s0} MB, $mode, caps: critical pressure free<${KILL_FREE}% swap+${MAX_SWAP_GROWTH}MB rss>${MAX_RSS_MB}MB): $*" >&2

set -m   # the command gets its own process group, killable as a whole
"$@" &
pid=$!
low=$f peak=0 reason="" code=0
while kill -0 "$pid" 2>/dev/null; do
  sleep "$INTERVAL"
  kill -0 "$pid" 2>/dev/null || break
  if ! f=$(free_pct) || ! valid_counter "$f" ||
     ! pressure=$(pressure_level) || ! valid_counter "$pressure" ||
     ! r=$(tree_rss_mb "$pid") || ! valid_counter "$r" ||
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
  elif [[ "$r" -gt "$MAX_RSS_MB" ]] && outgrown "$r" "$@"; then reason="process tree RSS ${r} MB > ${MAX_RSS_MB} MB"; code=92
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
hint=""
if [[ $rc -eq 0 && $peak -gt 0 ]]; then
  note_peak "$peak"
  enough=$(enough_for $((peak > known ? peak : known)))
  [[ $enough -ge $MAX_RSS_MB ]] || hint="; $MAX_RSS_MB MB reserved, --max-rss-mb $enough is enough"
fi
echo "[guard] done rc=$rc (lowest free ${low}%, peak tree RSS ${peak} MB, swap +${growth}$hint)" >&2
exit "$rc"
