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
# With DEPLOY_FROM_MAIN=true a deploy ships origin/main, while the library sync of run.sh commits on the branch checked out (dev): what it has
# just updated would not be in what ships. SOURCED by run.sh (bash 3.2 compatible; needs its info/ok/warn/err and lib/shared-cores.sh).
#
#   pm_publish_sync <back env file> <sync ok: 1|0>   between the sync and the deploy, nothing without DEPLOY_FROM_MAIN:
#     - every commit main lacks was made by update_common.sh: pushed to origin/<branch> and origin/main, the deploy goes on;
#     - the branch holds other work too: nothing is said, unless a shared core is missing on main (the deploy would ship the old one).
#       Then the commits are listed and publishing them is asked for; a "no", or no terminal to ask on, stops (exit 1);
#     - main has commits the branch lacks, or the branch is neither dev nor main: never published; exit 1 when a core is missing.
#   Fast-forward only, both branches or none, and exactly the commit that was checked: never a merge, never a force.
#
# update_common.sh signs its commits in the local reflog (GIT_REFLOG_ACTION=update_common, inherited by the project's shared-core-copies.sh):
# a commit another session makes on the same branch during the sync is not taken for one of them.

# pm_only_sync_commits <base> <head>: every commit of base..head was made here by update_common.sh. Anything unknown is a no.
pm_only_sync_commits() {
  local commits signed commit
  commits="$(git rev-list "$1..$2")" || return 1
  signed="$(git log -g --format='%H %gs' HEAD 2>/dev/null | sed -n 's/ update_common: .*//p')"
  for commit in ${commits}; do
    [[ $'\n'"${signed}"$'\n' == *$'\n'"${commit}"$'\n'* ]] || return 1
  done
}

# pm_push <branch> <commit>: origin/<branch> and origin/main on that commit, or neither.
pm_push() {
  local refs=("$2:refs/heads/main")
  [[ "$1" == main ]] || refs+=("$2:refs/heads/$1")
  git push -q --atomic origin "${refs[@]}" || return 1
  ok "Published ${1} on main ($(git rev-parse --short "$2"))"
}

# pm_confirm <question>: yes only on an explicit yes typed in a terminal.
pm_confirm() {
  local answer=""
  [[ -t 0 && -t 1 ]] || return 1
  read -r -p "$1 [y/N] " answer || true
  [[ "$(printf '%s' "${answer}" | tr '[:upper:]' '[:lower:]')" =~ ^(y|yes|o|oui)$ ]]
}

pm_publish_sync() {
  local from_main head branch missing publishable=0 core there here
  # shellcheck disable=SC1090 # the env file of the deployment, sourced as deploy-full.sh does
  from_main="$(set +eu; source "$1" >/dev/null 2>&1; printf '%s' "${DEPLOY_FROM_MAIN:-}" | tr '[:upper:]' '[:lower:]')"
  [[ "${from_main}" =~ ^(1|true|on|yes)$ ]] || return 0
  git fetch -q origin main 2>/dev/null || return 0   # no network: the deploy itself says it
  head="$(git rev-parse HEAD)"
  branch="$(git branch --show-current)"
  if [[ "${branch}" =~ ^(dev|main)$ ]] && git merge-base --is-ancestor origin/main "${head}"; then publishable=1; fi

  if (( publishable && $2 )) && [[ "${head}" != "$(git rev-parse origin/main)" ]] && pm_only_sync_commits origin/main "${head}"; then
    info "main only lacks the library sync: publishing it"
    git --no-pager log --oneline "origin/main..${head}"
    if pm_push "${branch}" "${head}"; then return 0; fi
    warn "The library sync could not be published on main (see above)"
  fi

  missing="$(vx_cores_unpublished origin/main)"
  [[ -n "${missing}" ]] || return 0
  err "This deploy ships origin/main, which does not have the shared cores of ${branch:-this checkout} yet:"
  while read -r core there here; do err "  ${core}: origin/main has ${there}, ${branch:-this checkout} has ${here}"; done <<< "${missing}"
  if (( publishable )); then
    err "Publishing ${branch} on main would add these $(git rev-list --count "origin/main..${head}") commit(s):"
    git --no-pager log --oneline "origin/main..${head}" >&2
    if pm_confirm "Publish ${branch} on main and go on with the deploy?" && pm_push "${branch}" "${head}"; then return 0; fi
    err "To publish them yourself, then run the same command again:"
    if [[ "${branch}" == main ]]; then err "  git push origin main"; else err "  git push origin ${branch} ${branch}:main"; fi
  else
    err "Merge ${branch:-it} into main and push main, then run the same command again."
  fi
  err "Nothing was deployed. (--no-update-common skips the library sync and this check.)"
  exit 1
}
