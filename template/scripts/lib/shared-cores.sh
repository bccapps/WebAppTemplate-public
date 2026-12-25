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
# Step 1b of update_common.sh: the shared cores follow the `main` of their own repository. SOURCED by update_common.sh, whose
# info/ok/warn/err, any_error, PROJECT_ROOT, sync_repo and bump_repo it uses (tested by shared-cores.test.mjs).
#
#   module of the app   core repository        library        checkout (else a sibling, see vx_core_checkout)
#   conversation        vx-conversation-core   vx-public      VX_CONVERSATION_CORE_DIR
#   llm-client          vx-llm-core            vx-private     VX_LLM_CORE_DIR
#   voice-live          vx-voice-engine        vx-private     VX_VOICE_ENGINE_DIR
#   lora                vx-lora                vx-private     VX_LORA_DIR
#
# For each module the app lists in shared-modules.json: fast-forward the core's checkout on origin/main, compare its stamp with the vendored
# one, and when they differ build its archive, vendor it into the back mount of the library, commit it there, publish the library
# (sync_repo) and bump its refs. Only what origin/main publishes is ever taken: the library is shared by every app. A checkout holding
# local work (another branch, unpushed commits, uncommitted files) is left untouched and the core comes from a detached copy of origin/main
# (vx_core_snapshot). A repository without `origin`: its local main. A failure restores the vendored files.
# An app that also keeps a copy of a core of its own (outside the libraries) gives an executable `scripts-local/shared-core-copies.sh`:
#   shared-core-copies.sh check  <module> <stamp> <checkout>              exit 0: nothing to do for that module (current, or no copy of it)
#   shared-core-copies.sh vendor <module> <stamp> <checkout> <archives>   copies from the archives just built and commits in the app;
#                                                                         exit 3: postponed (guard refusal…), any other failure: an error.
#                                                                         It restores its own files when it fails.
#   VX_GUARD          memory guard (guarded_run.sh) that wraps the cargo/WASM build; default: the one of an AICompanion checkout next to the core
#   VX_GUARD_RSS_MB   its RSS ceiling for that build (default 5000; vx-llm-core from nothing: 4.1 GB, 2026-12-25)
#   VX_CORE_SNAPSHOTS where the copies of origin/main are kept (default ~/.cache/vx-cores)
# A core kept as it was although nothing failed (guard refusal, no network…) is named in VX_CORES_POSTPONED: update_common.sh ends on it.
# run.sh also sources this file, for vx_cores_unpublished alone (lib/publish-main.sh).
# Another core: one line in vx_core_describe, one vx_core_vendor_<module> function.

VX_CORE_MODULES=(conversation llm-client voice-live lora)
VX_CORES_POSTPONED=""

# vx_core_describe <module>: sets CORE_REPO, CORE_LIB, CORE_DIR (the explicit checkout), CORE_COPIES (folders holding a VERSION) and
# CORE_PATHS (everything vendoring writes), both relative to the library.
vx_core_describe() {
  case "$1" in
    conversation)
      CORE_REPO=vx-conversation-core CORE_LIB=vx-public CORE_DIR="${VX_CONVERSATION_CORE_DIR:-}"
      CORE_COPIES=(nest/conversation/core react/conversation/core)
      CORE_PATHS=("${CORE_COPIES[@]}") ;;
    llm-client)
      CORE_REPO=vx-llm-core CORE_LIB=vx-private CORE_DIR="${VX_LLM_CORE_DIR:-}"
      CORE_COPIES=(nest/llm-client/core/vendor react/llm-client/core/vendor)
      CORE_PATHS=("${CORE_COPIES[@]}" nest/llm-client/setup react/llm-client/components/setup) ;;
    voice-live)
      CORE_REPO=vx-voice-engine CORE_LIB=vx-private CORE_DIR="${VX_VOICE_ENGINE_DIR:-}"
      CORE_COPIES=(nest/voice-live/core react/voice-live/core)
      CORE_PATHS=("${CORE_COPIES[@]}" nest/voice-live/protocol react/voice-live/protocol react/voice-live/locales) ;;
    lora)
      CORE_REPO=vx-lora CORE_LIB=vx-private CORE_DIR="${VX_LORA_DIR:-}"
      CORE_COPIES=(nest/lora/core react/lora/core)
      CORE_PATHS=("${CORE_COPIES[@]}") ;;
    *) return 1 ;;
  esac
  # Physical path: a vendoring script reached through a symbolic link does not recognise itself as the entry point and does nothing.
  CORE_MOUNT="$(cd "${PROJECT_ROOT}/back/.libs/${CORE_LIB}" 2>/dev/null && pwd -P || true)"
}

# vx_core_linked <module>: the app lists the module (back or front) in shared-modules.json.
vx_core_linked() {
  node -e '
    const list = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"));
    const names = Array.isArray(list) ? list : [...(list.nestcommon ?? []), ...(list.reactcommon ?? [])];
    process.exit(names.includes(process.argv[2]) ? 0 : 1);
  ' "${PROJECT_ROOT}/shared-modules.json" "$1" 2>/dev/null
}

# vx_core_checkout: prints the checkout of CORE_REPO. An explicit CORE_DIR is never replaced by another one; else the first of the
# siblings of the project (Apps/<project> or Apps/<group>/<project>), then ~/Dev/Apps and ~/projects.
vx_core_checkout() {
  local candidate candidates=("${CORE_DIR}")
  if [[ -z "${CORE_DIR}" ]]; then
    candidates=("${PROJECT_ROOT}/../${CORE_REPO}" "${PROJECT_ROOT}/../../${CORE_REPO}" "${HOME}/Dev/Apps/${CORE_REPO}" "${HOME}/projects/${CORE_REPO}")
  fi
  for candidate in "${candidates[@]}"; do
    if [[ -f "${candidate}/core/release/package.sh" ]]; then (cd "${candidate}" && pwd); return 0; fi
  done
  return 1
}

# vx_core_at_main <checkout>: fetches, then sets CORE_SOURCE to the folder holding what origin/main publishes; fails (with the reason) when
# nothing may be taken. Without an `origin` (a repository that only lives on this machine), the checkout itself, on main.
vx_core_at_main() {
  local checkout="$1" branch why=""
  branch="$(git -C "${checkout}" branch --show-current 2>/dev/null || true)"
  if ! git -C "${checkout}" remote get-url origin >/dev/null 2>&1; then
    if [[ "${branch}" == "main" ]]; then CORE_SOURCE="${checkout}"; return 0; fi
    why="on '${branch:-a detached HEAD}', not main"
  elif ! git -C "${checkout}" fetch -q origin 2>/dev/null; then why="fetch failed (no network?)"
  else
    [[ "${branch}" != "main" ]] || git -C "${checkout}" merge -q --ff-only origin/main >/dev/null 2>&1 || true
    vx_core_published "${checkout}"; return
  fi
  warn "${CORE_REPO}: ${checkout} ${why} — keeping the vendored core"; return 1
}

# vx_core_published <checkout>: CORE_SOURCE for origin/main as last fetched: the checkout when it sits exactly there with nothing local, else its snapshot.
vx_core_published() {
  local checkout="$1" head published
  head="$(git -C "${checkout}" rev-parse HEAD 2>/dev/null || true)"
  published="$(git -C "${checkout}" rev-parse -q --verify origin/main 2>/dev/null || true)"
  if [[ -z "${published}" ]]; then warn "${CORE_REPO}: ${checkout} has no origin/main — keeping the vendored core"; return 1; fi
  if [[ "${head}" == "${published}" && "$(git -C "${checkout}" branch --show-current)" == "main" && -z "$(git -C "${checkout}" status --porcelain)" ]]; then
    CORE_SOURCE="${checkout}"; return 0
  fi
  if ! vx_core_snapshot "${checkout}"; then warn "${CORE_REPO}: cannot prepare a copy of origin/main of ${checkout} — keeping the vendored core"; return 1; fi
  warn "${CORE_REPO}: ${checkout} holds local work — taking the published origin/main (${published:0:7}); unpushed and uncommitted work stays out"
}

# vx_core_snapshot <checkout>: CORE_SOURCE = a detached worktree of the checkout at origin/main. Its `node_modules` (ignored by git, too big to duplicate) are
# links to the checkout's. Never its `target`: cargo names a build by its path inside the workspace and only compares dates, so with one folder for both trees
# the build of one passes for up to date in the other, whatever its source (2026-12-25: a core tested, and nearly packaged, from an older commit).
vx_core_snapshot() {
  local checkout="$1" root="${VX_CORE_SNAPSHOTS:-${HOME}/.cache/vx-cores}" snapshot common built relative
  snapshot="${root}/$(basename "${checkout}")"
  common="$(git -C "${checkout}" rev-parse --path-format=absolute --git-common-dir)" || return 1
  if [[ "$(git -C "${snapshot}" rev-parse --path-format=absolute --git-common-dir 2>/dev/null || true)" == "${common}" ]]; then
    git -C "${snapshot}" checkout -q -f --detach origin/main || return 1
  else
    rm -rf "${snapshot}"; mkdir -p "${root}" && git -C "${checkout}" worktree prune && git -C "${checkout}" worktree add -q --detach "${snapshot}" origin/main || return 1
  fi
  # The `target` links of the copies made before 2026-12-25.
  find "${snapshot}" -maxdepth 4 -name target -type l -exec rm {} + || return 1
  mkdir -p "${common}/info"
  while IFS= read -r built; do
    relative="${built#"${checkout}"/}"
    # a link is not matched by a `folder/` ignore rule: without this line the stamp of the snapshot would read `-dirty`
    grep -qxF "/${relative}" "${common}/info/exclude" 2>/dev/null || echo "/${relative}" >> "${common}/info/exclude"
    [[ -e "${snapshot}/${relative}" ]] || { mkdir -p "$(dirname "${snapshot}/${relative}")" && ln -s "${built}" "${snapshot}/${relative}"; } || return 1
  done < <(find "${checkout}" -maxdepth 4 \( -name target -prune \) -o \( -name node_modules -type d -prune -print \))
  git -C "${snapshot}" clean -fdq || return 1
  CORE_SOURCE="${snapshot}"
}

# vx_core_current <stamp>: every vendored copy carries that stamp.
vx_core_current() {
  local copy
  for copy in "${CORE_COPIES[@]}"; do
    [[ "$(cat "${CORE_MOUNT}/${copy}/VERSION" 2>/dev/null || true)" == "$1" ]] || return 1
  done
}

# vx_core_kits_current <checkout>: the access-setup kits delivered with the LLM core are those of its main (true for the other cores).
vx_core_kits_current() {
  [[ "${CORE_REPO}" == vx-llm-core && -f "${CORE_MOUNT}/scripts/sync-access-setup-kits.mjs" ]] || return 0
  local pair want
  for pair in "kits/nest nest/llm-client/setup" "kits/react react/llm-client/components/setup"; do
    want="$(git -C "$1" log -1 --format=%h -- "${pair%% *}" kits/CONTRACT.md)"
    grep -q "\"kitCommit\": \"${want}\"" "${CORE_MOUNT}/${pair#* }/UPSTREAM.json" 2>/dev/null || return 1
  done
}

# vx_core_build <source> <dist dir> <checkout>: the archives an app vendors (no C library), under the memory guard when there is one (looked for next to
# the checkout, not next to a snapshot). 3 = the guard refused to start. What a snapshot built is not kept: several GB for little time saved.
vx_core_build() {
  local guard="${VX_GUARD:-$3/../AICompanion/tools/guarded_run.sh}" run=() rc=0
  if [[ -x "${guard}" ]]; then run=("${guard}" --max-rss-mb "${VX_GUARD_RSS_MB:-5000}" --)
  elif [[ -n "${VX_GUARD:-}" ]]; then err "${CORE_REPO}: VX_GUARD=${VX_GUARD} is not executable"; return 1
  fi
  env VX_CORE_DIST="$2" ${run[@]+"${run[@]}"} "$1/core/release/package.sh" --wasm-only >/dev/null || rc=$?
  if [[ "$1" != "$3" && ! "$1" -ef "$3" ]]; then rm -rf "${1:?}/target"; fi
  return "${rc}"
}

# vx_core_vendor_<module> <checkout> <stamp> <dist dir>: from the archives to the two copies of the library.
vx_core_vendor_conversation() {
  local script="${CORE_MOUNT}/nest/conversation/scripts/vendor-core.mjs" archive="$3/vx-conversation-core-${2%%+*}-wasm.tgz"
  node "${script}" --from "${archive}" \
    && node "${script}" --from "${archive}" --dest "${CORE_MOUNT}/react/conversation/core" \
         --only facade/esm,web,types,kits/react,kits/messages,schema
}
vx_core_vendor_llm_client() {
  local archive="$3/vx-llm-core-${2%%+*}-wasm"
  node "${CORE_MOUNT}/nest/llm-client/scripts/vendor-core.mjs" "$2" --from "${archive}.tgz" --from-back "${archive}-back.tgz"
}
vx_core_vendor_voice_live() {
  local scripts="${CORE_MOUNT}/nest/voice-live/scripts" react="${CORE_MOUNT}/react/voice-live"
  node "${scripts}/vendor-core.mjs" "$2" --from "$3/vx-voice-core-${2%%+*}-wasm.tgz" --react "${react}" \
    && node "${scripts}/sync-protocol.mjs" --react "${react}"
}
vx_core_vendor_lora() {
  node "${CORE_MOUNT}/nest/lora/scripts/vendor-core.mjs" "$2" --from "$3/vx-lora-${2%%+*}-js.tgz"
}

# vx_core_save / vx_core_restore <dir>: the vendored files as they were, put back when a step fails.
vx_core_save() {
  local path
  for path in "${CORE_PATHS[@]}"; do
    [[ -e "${CORE_MOUNT}/${path}" ]] || continue
    mkdir -p "$1/$(dirname "${path}")" && cp -R "${CORE_MOUNT}/${path}" "$1/${path}" || return 1
  done
}
vx_core_restore() {
  local path
  for path in "${CORE_PATHS[@]}"; do
    rm -rf "${CORE_MOUNT:?}/${path}"
    [[ ! -e "$1/${path}" ]] || cp -R "$1/${path}" "${CORE_MOUNT}/${path}"
  done
}

# vx_core_refresh <module> <checkout> <stamp> <work dir>: vendors what is stale in the library, from the archives of <work dir>/dist.
vx_core_refresh() {
  local module="$1" engine="$2" stamp="$3" work="$4"
  if ! vx_core_current "${stamp}"; then
    "vx_core_vendor_${module//-/_}" "${engine}" "${stamp}" "${work}/dist" || return 1
    vx_core_current "${stamp}" || { err "${CORE_REPO}: the archive does not carry ${stamp} (did the checkout move during the build?)"; return 1; }
  fi
  if [[ "${CORE_REPO}" == vx-llm-core && -f "${CORE_MOUNT}/scripts/sync-access-setup-kits.mjs" ]]; then
    VX_LLM_CORE_DIR="${engine}" node "${CORE_MOUNT}/scripts/sync-access-setup-kits.mjs" || return 1
  fi
}

# vx_core_publish <module> <stamp>: commits the vendored files in the library, pushes it, aligns the front mount, bumps the refs.
vx_core_publish() {
  local path present=()
  for path in "${CORE_PATHS[@]}"; do [[ ! -e "${CORE_MOUNT}/${path}" ]] || present+=("${path}"); done
  git -C "${CORE_MOUNT}" add -A -- "${present[@]}"
  if ! git -C "${CORE_MOUNT}" diff --cached --quiet -- "${present[@]}"; then
    git -C "${CORE_MOUNT}" commit -q -m "chore($1): vendor ${CORE_REPO} $2" -- "${present[@]}" \
      || { err "${CORE_REPO}: commit refused in ${CORE_LIB} (see above)"; return 1; }
  fi
  sync_repo "${CORE_LIB}" && bump_repo "${CORE_LIB}"
}

# vx_core_library <module> <checkout> <stamp> <work dir>: the library's copies, then its publication. A failure restores the files.
vx_core_library() {
  if ! vx_core_save "$4/saved"; then err "${CORE_REPO}: cannot save the vendored core"; any_error=1; return 0; fi
  if ! vx_core_refresh "$@"; then
    vx_core_restore "$4/saved"
    err "${CORE_REPO}: vendoring $3 failed (see above) — the vendored core is unchanged"; any_error=1; return 0
  fi
  if vx_core_publish "$1" "$3"; then ok "${CORE_REPO}: vendored $3"; else any_error=1; fi
}

# vx_core_app check|vendor …: the app's own copies (see the header). An app without the script has none.
vx_core_app() {
  local script="${PROJECT_ROOT}/scripts-local/shared-core-copies.sh"
  [[ ! -x "${script}" ]] || "${script}" "$@"
}
vx_core_app_vendor() {       # <module> <stamp> <checkout> <archives>
  local rc=0
  vx_core_app vendor "$@" || rc=$?
  case "${rc}" in
    0) ok "${CORE_REPO}: the app's own copies are at $2" ;;
    3) warn "${CORE_REPO}: the app's own copies are postponed (see above) — re-run later"; vx_core_postponed ;;
    *) err "${CORE_REPO}: the app's own copies could not be updated (see above)"; any_error=1 ;;
  esac
}

# vx_core_postponed: CORE_REPO stays as vendored, for a reason just said that is not an error.
vx_core_postponed() {
  [[ " ${VX_CORES_POSTPONED} " == *" ${CORE_REPO} "* ]] || VX_CORES_POSTPONED="${VX_CORES_POSTPONED:+${VX_CORES_POSTPONED} }${CORE_REPO}"
}

# vx_core_usable <checkout>: sets CORE_SOURCE and CORE_STAMP; fails (said) when nothing may be taken from it.
vx_core_usable() {
  vx_core_at_main "$1" || return 1
  CORE_STAMP="$("${CORE_SOURCE}/core/release/package.sh" --stamp)" || { err "${CORE_REPO}: cannot read the stamp"; any_error=1; return 1; }
  [[ "${CORE_STAMP}" != *-dirty ]] || { warn "${CORE_REPO}: ${CORE_SOURCE} has uncommitted core changes — keeping the vendored core"; return 1; }
}

# vx_sync_core <module>: the whole step for one core. Never stops the caller; an error sets any_error.
vx_sync_core() {
  local module="$1" checkout engine work rc=0 library=0 app=0
  vx_core_describe "${module}" && vx_core_linked "${module}" || return 0
  [[ -n "${CORE_MOUNT}" && -f "${CORE_MOUNT}/nest/${module}/scripts/vendor-core.mjs" ]] || return 0
  if ! checkout="$(vx_core_checkout)"; then
    info "${CORE_REPO}: no checkout found — keeping the vendored core"; return 0
  fi
  vx_core_usable "${checkout}" || { vx_core_postponed; return 0; }
  engine="${CORE_SOURCE}"
  vx_core_current "${CORE_STAMP}" || library=1
  vx_core_app check "${module}" "${CORE_STAMP}" "${engine}" || app=1
  if (( library == 0 && app == 0 )) && vx_core_kits_current "${engine}"; then ok "${CORE_REPO}: up to date (${CORE_STAMP})"; return 0; fi
  work="$(mktemp -d)"
  if (( library || app )); then
    info "${CORE_REPO}: building ${CORE_STAMP} (vendored: $(cat "${CORE_MOUNT}/${CORE_COPIES[0]}/VERSION" 2>/dev/null || echo none))"
    vx_core_build "${engine}" "${work}/dist" "${checkout}" || rc=$?
  fi
  case "${rc}" in
    0) if (( library )) || ! vx_core_kits_current "${engine}"; then vx_core_library "${module}" "${engine}" "${CORE_STAMP}" "${work}"; fi
       if (( app )); then vx_core_app_vendor "${module}" "${CORE_STAMP}" "${engine}" "${work}/dist"; fi ;;
    3) warn "${CORE_REPO}: the memory guard refused the build (low memory, or another heavy process) — keeping the vendored core, re-run later"; vx_core_postponed ;;
    *) err "${CORE_REPO}: building ${CORE_STAMP} failed (see above) — the vendored core is unchanged"; any_error=1 ;;
  esac
  rm -rf "${work}"
}

# vx_core_stamp_in <ref>: the stamp of CORE_REPO in the library commit that <ref> of the project records; nothing when either is unknown here.
vx_core_stamp_in() {
  local pointer
  pointer="$(git -C "${PROJECT_ROOT}" rev-parse -q --verify "$1:./back/.libs/${CORE_LIB}" 2>/dev/null)" && [[ -n "${pointer}" ]] || return 0
  git -C "${CORE_MOUNT}" show "${pointer}:${CORE_COPIES[0]}/VERSION" 2>/dev/null || true
}

# vx_cores_unpublished <ref>: one line per shared core of the app that HEAD records and <ref> does not have yet: "<core> <stamp in ref> <stamp in HEAD>".
# A <ref> whose library is ahead of HEAD's misses nothing.
vx_cores_unpublished() {
  local ref="$1" module here there
  for module in "${VX_CORE_MODULES[@]}"; do
    vx_core_describe "${module}" && vx_core_linked "${module}" && [[ -n "${CORE_MOUNT}" ]] || continue
    here="$(vx_core_stamp_in HEAD)"
    there="$(vx_core_stamp_in "${ref}")"
    [[ -n "${here}" && "${here}" != "${there}" ]] || continue
    if git -C "${CORE_MOUNT}" merge-base --is-ancestor "$(git -C "${PROJECT_ROOT}" rev-parse "HEAD:./back/.libs/${CORE_LIB}")" \
      "$(git -C "${PROJECT_ROOT}" rev-parse "${ref}:./back/.libs/${CORE_LIB}")" 2>/dev/null; then continue; fi
    echo "${CORE_REPO} ${there:-none} ${here}"
  done
}
