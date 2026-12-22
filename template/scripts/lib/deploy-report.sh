#!/usr/bin/env bash

# =============================================================================
# VXFramework
#
# Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
# SPDX-License-Identifier: MIT
#
# Licensed under the MIT License. See LICENSE in the project root.
# =============================================================================
#
# Failure recap of deploy-full.sh. SOURCED (bash 3.2 compatible), after the logging functions. A failed deploy ends with one
# block, printed LAST: the step that failed, the lines of its output that say why, what is already live on the servers and
# what to do next. A successful deploy prints nothing.
#
#   dr_step "front build"             the step now running
#   dr_live "back on <host>"          something now serves the new version
#   dr_run <cmd> [args…]              runs <cmd> (output still shown) and keeps the lines that explain its failure
#   dr_report <exit code>             the recap (EXIT trap)
# =============================================================================

DR_STEP="configuration checks"
DR_LIVE=()
DR_ERRORS=()
DR_CAUSE=""
DR_BUSY=0

dr_step() {
  DR_STEP="$1"
  DR_CAUSE=""
}

dr_live() { DR_LIVE+=("$1"); }

dr_note_error() { DR_ERRORS+=("$1"); }

dr_in() { (cd "$1" && shift && "$@"); }

# The lines of <logfile> that explain a failure, colours removed, long lines cut; the last lines when none is recognised.
dr_extract() {
  local plain out
  plain="$(sed $'s/\033\\[[0-9;]*[A-Za-z]//g' "$1")"
  out="$(printf '%s\n' "${plain}" | grep -E -A2 '^GUARD REFUSED' | cut -c1-140 || true)"
  out+=$'\n'"$(printf '%s\n' "${plain}" \
    | grep -E '^pre-deploy: |error during build|\[UNLOADABLE_DEPENDENCY\]|Could not (load|resolve)|error(\[E[0-9]+\])?:|error TS[0-9]+|npm (ERR!|error)|^(Error|ERROR)[ :]' \
    || true)"
  out="$(printf '%s\n' "${out}" | cut -c1-200 | awk 'NF && !seen[$0]++' | head -n 12)"
  if [[ -z "${out}" ]]; then
    out="$(printf '%s\n' "${plain}" | awk 'NF' | tail -n 8 | cut -c1-200)"
  fi
  printf '%s\n' "${out}"
}

dr_run() {
  local log rc
  log="$(mktemp "${TMPDIR:-/tmp}/deploy-step.XXXXXX")" || { "$@"; return $?; }
  if "$@" 2>&1 | tee "${log}"; then
    rm -f "${log}"
    return 0
  else
    rc=${PIPESTATUS[0]}
  fi
  DR_CAUSE="$(dr_extract "${log}")"
  rm -f "${log}"
  return "${rc}"
}

dr_report() {
  local rc="$1" i line
  [[ "${rc}" -ne 0 && "${DR_BUSY}" -eq 0 ]] || return 0
  DR_BUSY=1
  {
    echo
    echo "==================== DEPLOY FAILED (exit ${rc}) ===================="
    echo "Failed step : ${DR_STEP}"
    if [[ -n "${DR_CAUSE}" ]]; then
      echo "Cause       :"
      while IFS= read -r line; do echo "  ${line}"; done <<<"${DR_CAUSE}"
    fi
    if [[ ${#DR_ERRORS[@]} -gt 0 ]]; then
      echo "Reported    :"
      i=$(( ${#DR_ERRORS[@]} > 3 ? ${#DR_ERRORS[@]} - 3 : 0 ))
      while [[ ${i} -lt ${#DR_ERRORS[@]} ]]; do echo "  ${DR_ERRORS[i]}"; i=$((i + 1)); done
    fi
    case "${rc}" in
      3) echo "Servers     : the previous version was restored." ;;
      4) echo "Servers     : THE ROLLBACK FAILED — check the hosts now." ;;
      *)
        if [[ ${#DR_LIVE[@]} -eq 0 ]]; then
          echo "Servers     : nothing was switched by this run."
        else
          echo "Servers     : ALREADY LIVE with the new version (the rest was not deployed):"
          for line in "${DR_LIVE[@]}"; do echo "  ${line}"; done
        fi ;;
    esac
    if [[ "${DR_CAUSE}" == *"GUARD REFUSED"* ]]; then
      echo "Next        : another heavy build is running on this machine (PIDs above). Wait for it, then run the same command again."
    else
      echo "Next        : fix the cause above, then run the same command again."
    fi
    echo "================================================================"
  } >&2
  return 0
}
