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
# Single place where the deploy scripts decide WHICH compose file a deployment uses. SOURCED by run.sh, deploy-full.sh,
# migrate-db.sh and restart.sh (after lib/db-engine.sh, from the project root: paths are relative to it).
#
# Two ways to pick the hardened profile (scripts/docker-compose-hardened.yml), strictly equivalent:
#   - COMPOSE_FILE_NAME=scripts/docker-compose-hardened.yml (back/.env or the environment) — the historical way;
#   - the `--harden` flag of run.sh / deploy-full.sh / migrate-db.sh / restart.sh, which sets DEPLOY_HARDEN=1 for the
#     scripts it launches.
# With the flag, the resolution NEVER falls back to the default compose file: a missing hardened file, or a
# COMPOSE_FILE_NAME naming another file, stops the script (exit 1) before anything is built, pushed or started.
# Without the flag (DEPLOY_HARDEN unset/0) and without COMPOSE_FILE_NAME nothing changes: the default file of the DB
# engine is used.
#
#   cf_harden_requested                 returns 0 when DEPLOY_HARDEN asks for the hardened profile (1|true|on|yes),
#                                       1 when it does not (unset|""|0|false|off|no); any other value exits 1.
#   assert_harden_request <name> [src]  exits 1 when the hardened file is missing, or when <name> (a COMPOSE_FILE_NAME
#                                       value, "" = unset) names another file (src = where it comes from, for the message).
#   cf_peek_env_value <env file>        prints the COMPOSE_FILE_NAME an env file would give once sourced (nothing when
#                                       absent or empty): lets run.sh refuse BEFORE the library sync.
#   harden_preflight <back env file>    run.sh: with --harden, validates the request against the env file and the
#                                       environment, then exports COMPOSE_FILE_NAME (what an older deploy-full.sh,
#                                       e.g. the one of a DEPLOY_FROM_MAIN clone, reads). No-op without the flag.
#   resolve_compose_file_path <default> sets COMPOSE_FILE_PATH (no leading ./): the hardened file under --harden, else
#                                       ${COMPOSE_FILE_NAME:-<default>} exactly as the scripts always did.
#
# Project OVERRIDE file (COMPOSE_OVERRIDE_FILE): a compose file owned by the project, merged by Compose on top of the file
# above (hardened one included), so a project never copies a template compose file to add a volume or a `group_add`.
#   - COMPOSE_OVERRIDE_FILE unset            -> scripts-local/docker-compose.override.yml when it exists, else no override
#                                               (nothing changes: every command line is exactly what it was);
#   - COMPOSE_OVERRIDE_FILE=<path>           -> that file (relative to the project root, inside it); missing = exit 1;
#   - COMPOSE_OVERRIDE_FILE= (set, empty)    -> no override, the default file included.
# How it reaches Compose: the build context of a deployment is flat and every `docker compose` call of deploy-full.sh,
# lib/deploy-versions.sh and lib/deploy-images.sh gives `--project-directory <context>` and NO `-f`: Compose then loads
# docker-compose.yml AND docker-compose.override.yml of that directory. The override is therefore staged under that
# name (stage_compose_override, same `../back` -> `./back` rewrite as the main file) and no call site changes: none can
# miss it. A call that names its file (`--file` / `-f`: migrate-db.sh, restart.sh) disables that auto-load and passes the override
# as a second file itself (COMPOSE_OVERRIDE_PATH, or STAGED_COMPOSE_OVERRIDE).
#
#   resolve_compose_override_path       sets COMPOSE_OVERRIDE_PATH ("" = none); exits 1 on a missing explicit file, a path
#                                       outside the project, or an environment COMPOSE_FILE (it would replace the file list
#                                       Compose builds, override included). Call it before anything is built or started.
#   override_preflight <back env file>  run.sh: resolve_compose_override_path with that env file read (in a subshell), so
#                                       a missing explicit file stops BEFORE the library sync, like harden_preflight.
#   stage_compose_override <context>    copies the override (rewritten) to <context>/docker-compose.override.yml and sets
#                                       STAGED_COMPOSE_OVERRIDE (its path, "" = none); removes a stale one.
# =============================================================================

HARDENED_COMPOSE_FILE="scripts/docker-compose-hardened.yml"

declare -F load_env_file >/dev/null || source "$(dirname "${BASH_SOURCE[0]}")/env-file.sh"

cf_harden_requested() {
  local raw
  raw="$(printf '%s' "${DEPLOY_HARDEN:-}" | tr '[:upper:]' '[:lower:]')"
  case "${raw}" in
    1|true|on|yes) return 0 ;;
    ""|0|false|off|no) return 1 ;;
    *)
      echo "Error: DEPLOY_HARDEN='${DEPLOY_HARDEN}' is not valid (expected 1|0, also true|false|on|off|yes|no); use the --harden flag or unset it." >&2
      exit 1
      ;;
  esac
}

assert_harden_request() {
  local name="${1:-}" src="${2:-COMPOSE_FILE_NAME}"
  if [[ -n "${name}" && "${name#./}" != "${HARDENED_COMPOSE_FILE}" ]]; then
    echo "Error: --harden selects ${HARDENED_COMPOSE_FILE} but ${src} already sets COMPOSE_FILE_NAME=${name}." >&2
    echo "       Remove one of the two (COMPOSE_FILE_NAME=${HARDENED_COMPOSE_FILE} is equivalent to --harden); nothing was deployed." >&2
    exit 1
  fi
  if [[ ! -f "${HARDENED_COMPOSE_FILE}" ]]; then
    echo "Error: --harden needs ${HARDENED_COMPOSE_FILE} (relative to the project root $(pwd)) and it does not exist." >&2
    echo "       Not falling back to the default compose file; update the scripts/ library or drop --harden." >&2
    exit 1
  fi
}

cf_peek_env_value() {
  local file="$1"
  [[ -f "${file}" ]] || return 0
  { grep -E '^[[:space:]]*(export[[:space:]]+)?COMPOSE_FILE_NAME=' "${file}" 2>/dev/null || true; } \
    | tail -1 | cut -d'=' -f2- \
    | sed -E 's/[[:space:]]+#.*$//; s/^[[:space:]]+//; s/[[:space:]]+$//' \
    | tr -d $'"\''
}

harden_preflight() {
  cf_harden_requested || return 0
  local name="${COMPOSE_FILE_NAME:-}" src="the environment" from_file
  from_file="$(cf_peek_env_value "$1")"
  if [[ -n "${from_file}" ]]; then
    name="${from_file}"
    src="$1"
  fi
  assert_harden_request "${name}" "${src}"
  export DEPLOY_HARDEN=1
  export COMPOSE_FILE_NAME="${HARDENED_COMPOSE_FILE}"
}

resolve_compose_file_path() {
  if cf_harden_requested; then
    assert_harden_request "${COMPOSE_FILE_NAME:-}" "COMPOSE_FILE_NAME"
    COMPOSE_FILE_PATH="${HARDENED_COMPOSE_FILE}"
    export COMPOSE_FILE_NAME="${HARDENED_COMPOSE_FILE}"
    return 0
  fi
  COMPOSE_FILE_PATH="${COMPOSE_FILE_NAME:-$1}"
  COMPOSE_FILE_PATH="${COMPOSE_FILE_PATH#./}"
}

DEFAULT_COMPOSE_OVERRIDE_FILE="scripts-local/docker-compose.override.yml"
STAGED_COMPOSE_OVERRIDE_NAME="docker-compose.override.yml"
COMPOSE_OVERRIDE_PATH=""
STAGED_COMPOSE_OVERRIDE=""

resolve_compose_override_path() {
  local name
  COMPOSE_OVERRIDE_PATH=""
  if [[ -n "${COMPOSE_OVERRIDE_FILE+x}" ]]; then
    name="${COMPOSE_OVERRIDE_FILE}"
    [[ -n "${name}" ]] || return 0
    name="${name#./}"
    if [[ "${name}" == /* || "${name}" == "~"* || "/${name}/" == *"/../"* ]]; then
      echo "Error: COMPOSE_OVERRIDE_FILE='${COMPOSE_OVERRIDE_FILE}' must be a path inside the project (relative to $(pwd)), without '..'." >&2
      exit 1
    fi
    if [[ ! -f "${name}" ]]; then
      echo "Error: COMPOSE_OVERRIDE_FILE=${COMPOSE_OVERRIDE_FILE} but ${name} does not exist (relative to the project root $(pwd))." >&2
      echo "       Not falling back to no override; create it, fix the path, or set COMPOSE_OVERRIDE_FILE= (empty) to deploy without one. Nothing was deployed." >&2
      exit 1
    fi
  else
    name="${DEFAULT_COMPOSE_OVERRIDE_FILE}"
    [[ -f "${name}" ]] || return 0
  fi
  if [[ -n "${COMPOSE_FILE:-}" ]]; then
    echo "Error: the environment variable COMPOSE_FILE is set ('${COMPOSE_FILE}'): Compose would use it instead of docker-compose.yml + the override ${name}." >&2
    echo "       Unset COMPOSE_FILE, or disable the override with COMPOSE_OVERRIDE_FILE= (empty). Nothing was deployed." >&2
    exit 1
  fi
  COMPOSE_OVERRIDE_PATH="${name}"
}

stage_compose_override() {
  local dst="${1}/${STAGED_COMPOSE_OVERRIDE_NAME}"
  STAGED_COMPOSE_OVERRIDE=""
  rm -f "${dst}"
  [[ -n "${COMPOSE_OVERRIDE_PATH}" ]] || return 0
  if ! sed -e 's|\.\./back|./back|g' -e 's|\.\./front|./front|g' "${COMPOSE_OVERRIDE_PATH}" > "${dst}"; then
    echo "Error: could not stage the compose override ${COMPOSE_OVERRIDE_PATH} into ${1}." >&2
    exit 1
  fi
  STAGED_COMPOSE_OVERRIDE="${dst}"
}

# Stages the other env files the staged compose files read (docker-compose.yml: back/.env.dev for db). A build stages the whole
# back/; a tag already pushed and a rollback do not, and Compose then refused to start anything, the old containers being gone.
stage_compose_env_files() {
  local context="$1" ref
  while IFS= read -r ref; do
    if [[ -e "${context}/${ref}" || ! -f "${ref}" ]]; then continue; fi
    mkdir -p "$(dirname "${context}/${ref}")"
    if ! cp -p "${ref}" "${context}/${ref}"; then
      echo "Error: could not stage ${ref}, which the compose file reads, into ${context}." >&2
      exit 1
    fi
  done < <(cat "${context}/docker-compose.yml" ${STAGED_COMPOSE_OVERRIDE:+"${STAGED_COMPOSE_OVERRIDE}"} \
    | grep -vE '^[[:space:]]*#' | grep -oE '\./(back|front)/\.env\.[A-Za-z0-9_.-]+' | sed 's|^\./||' | sort -u)
}

# compose_project_ready <context> <compose command...>: can Compose read the staged project (env files, variables, syntax)? It
# only says so at `up`, once the old containers are gone, and the automatic rollback then fails on the same point: asked before
# the switch, while the current version serves. Prints Compose's reason on stderr.
compose_project_ready() {
  local context="$1" out rc=0 front_env=""
  shift
  # `config` reads every service, the front included, which `--target=back` neither starts nor stages.
  if [[ ! -e "${context}/front/.env" ]]; then
    front_env="${context}/front/.env"
    mkdir -p "${context}/front"
    : > "${front_env}"
  fi
  out="$("$@" config -q 2>&1)" || rc=1
  if [[ -n "${front_env}" ]]; then rm -f "${front_env}"; fi
  if [[ "${rc}" -ne 0 ]]; then printf '%s\n' "${out}" | grep -v 'level=warning' >&2 || true; fi
  return "${rc}"
}

override_preflight() {
  local file="${1:-}"
  (
    if [[ -n "${file}" && -f "${file}" ]]; then
      load_env_file "${file}" || exit 1
    fi
    resolve_compose_override_path
  ) || exit 1
}
