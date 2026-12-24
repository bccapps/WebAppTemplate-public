#!/usr/bin/env bash

# =============================================================================
# VXFramework
#
# Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
# SPDX-License-Identifier: MIT
#
# Licensed under the MIT License. See LICENSE in the project root.
# =============================================================================

set -euo pipefail

# ============================================================
# run.sh — Unified launcher for dev / preprod / prod
# ============================================================
# Designed to live in a shared scripts/ directory (symlinked from
# each project). Resolves PROJECT_ROOT as the parent of scripts/.
#
# Usage:
#   ./scripts/run.sh dev              Start infra + back + front
#   ./scripts/run.sh --trace-deprecation   Same as `dev`, with the back started under `node --trace-deprecation`
#                                     (full stack of every deprecation warning); also accepted after any
#                                     command, e.g. `dev --trace-deprecation` (only `dev` starts a local back)
#   ./scripts/run.sh dev --pull-only  Same as `dev`, but the shared-library sync only pulls (update_common.sh --pull-only:
#                                     no commit, no push, no parent ref bump); combinable with --infra-only
#   ./scripts/run.sh dev --infra-only Start only infra containers
#                                     (dev also starts scripts-local/dev-services.sh when
#                                     present and executable — DEV_SERVICES_HOOK, opt-in)
#   ./scripts/run.sh preprod          Deploy to preprod (uses .env.preprod)
#   ./scripts/run.sh preprod --migrate   Also run DB migrations before deploying
#   ./scripts/run.sh prod             Deploy to prod (uses back/.env + front/.env) through deploy-full.sh
#   ./scripts/run.sh prod --migrate   Also run DB migrations before deploying
#   ./scripts/run.sh preprod|prod --no-update-common
#                                     Skip the shared-library sync (update_common.sh: commit + push of the libs);
#                                     also SKIP_UPDATE_COMMON=1. Used by Agent Hub's deploy button.
#                                     Without it, a DEPLOY_FROM_MAIN deploy stops after the sync when origin/main lacks a
#                                     shared core this branch has (assert_shared_cores_published): publish it, run again.
#   ./scripts/run.sh preprod|prod --build [--push]
#   ./scripts/run.sh preprod|prod --deploy --tag=<tag>
#                                     Registry mode (DEPLOY_REGISTRY set, see deploy-full.sh --help): build the image(s) on the
#                                     builder (--push: and push them), or ship an already pushed tag to the hosts without
#                                     building. --build/--push touch no host and run no migration; --deploy alone skips the
#                                     library sync (what was built is what is shipped). No phase flag = build + push + deploy.
#   ./scripts/run.sh preprod|prod --branch <name> | --git-tag <name>
#                                     Deploy that git branch (origin/<name>) or tag instead of the working copy: the same
#                                     clean temporary clone as DEPLOY_FROM_MAIN=true (deploy-full.sh, lib/deploy-from-main.sh),
#                                     the working copy is never switched or touched. `--branch=<name>` also works. One of the
#                                     two only. The shared-library sync is skipped (the libraries stay at the commits that ref
#                                     records) and --migrate is refused (the migrations would come from the working copy,
#                                     not from that ref). Not `--tag`: `--tag=<tag>` is the IMAGE tag of registry mode.
#   ./scripts/run.sh preprod|prod|rollback --harden
#                                     Hardened compose profile (scripts/docker-compose-hardened.yml), in any position
#                                     among the options (`prod --harden --migrate`, `--harden prod`). Exactly the same as
#                                     COMPOSE_FILE_NAME=scripts/docker-compose-hardened.yml (back/.env or environment),
#                                     which keeps working. Refuses to start (exit 1, before the library sync, nothing
#                                     deployed) when scripts/docker-compose-hardened.yml is missing or when
#                                     COMPOSE_FILE_NAME already names another compose file; never falls back to the
#                                     default one. Applies to the migration, the deploy and the rollback.
#   COMPOSE_OVERRIDE_FILE (back/.env*)  Project compose override merged on top of the compose file (default
#                                     scripts-local/docker-compose.override.yml when it exists; empty = none). A missing explicit
#                                     file refuses to start (exit 1, before the library sync). See deploy-full.sh --help.
#   ./scripts/run.sh rollback <preprod|prod> [--restore-db] [--target=all|back|front]
#                                     Swap back to the previous version kept by the last deploy (no build, no library
#                                     sync, no submodule update). --restore-db also restores the SQLite backup taken
#                                     before the current version started. Running it twice rolls forward again.
#
# A deploy keeps the previous images/env on each host and rolls back by itself when the new back is not healthy
# (exit 3 = failed, previous version restored; exit 4 = failed, rollback failed; --no-auto-rollback disables).
# Details: deploy-full.sh --help and the template README (Deploy section).
#   ./scripts/run.sh stop [dev|preprod|all]
#   ./scripts/run.sh status
#
# DB migrations (migrate-db.sh) are NEVER run unless --migrate is passed
# explicitly, and are auto-skipped even then if the target env file sets
# DB_SCHEMA_MODE=sync — synchronize already keeps the schema
# up to date there, so running migrations on top of it is redundant and
# unsafe (TypeORM's synchronize doesn't understand native table partitioning
# etc.; mixing the two on the same run is asking for a bad interaction).
# Set DB_SCHEMA_MODE=migrations (or manual) in that env
# file first if migrations should be the authoritative way schema changes reach that target.
# ============================================================

# Resolve project root (parent of scripts/)
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
source "${SCRIPT_DIR}/lib/db-engine.sh"
source "${SCRIPT_DIR}/lib/compose-file.sh"
source "${SCRIPT_DIR}/lib/shared-cores.sh"
cd "${PROJECT_ROOT}"

# ---------- Colours ----------
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
NC='\033[0m'

info()  { printf "${CYAN}==> %s${NC}\n" "$*"; }
ok()    { printf "${GREEN}==> %s${NC}\n" "$*"; }
warn()  { printf "${YELLOW}==> %s${NC}\n" "$*"; }
err()   { printf "${RED}==> %s${NC}\n" "$*" >&2; }

# ---------- Helpers ----------
require_env_file() {
  if [[ ! -f "$1" ]]; then
    err "Missing env file: $1"
    exit 1
  fi
}

load_env() {
  local env_file="$1"
  require_env_file "${env_file}"
  set -a
  # shellcheck disable=SC1090
  source "${env_file}"
  set +a
}

wait_for_postgres() {
  local container="$1"
  local max_wait=30
  local elapsed=0
  info "Waiting for postgres (${container}) to be ready..."
  while ! docker exec "${container}" pg_isready -q 2>/dev/null; do
    sleep 1
    elapsed=$((elapsed + 1))
    if [[ ${elapsed} -ge ${max_wait} ]]; then
      err "Postgres did not become ready within ${max_wait}s"
      exit 1
    fi
  done
  ok "Postgres is ready (${elapsed}s)"
}

resolve_realpath() {
  python3 - "$1" <<'PY'
import os, sys
print(os.path.realpath(sys.argv[1]))
PY
}

# Keep .repo-map.md (CLAUDE.md §9) fresh: regenerate it when scripts/repo_map.py
# says it is stale or missing. Best effort — never blocks a launch. Bytecode
# writing is off so the shared scripts/ directory does not get a __pycache__.
ensure_repo_map() {
  local script="${SCRIPT_DIR}/repo_map.py"
  [[ -f "${script}" ]] || return 0
  if ! command -v python3 >/dev/null 2>&1; then
    warn "python3 not found — skipping repo map check"
    return 0
  fi
  if PYTHONDONTWRITEBYTECODE=1 python3 "${script}" "${PROJECT_ROOT}" --check >/dev/null 2>&1; then
    return 0
  fi
  info "Repo map is stale — regenerating..."
  PYTHONDONTWRITEBYTECODE=1 python3 "${script}" "${PROJECT_ROOT}" --save --stats >/dev/null 2>&1 \
    || warn "Repo map generation failed — continuing anyway"
}

# Point at the local Docker socket if the daemon is already reachable.
# Clears any inherited DOCKER_HOST (e.g. ssh:// from user's shell). Never
# launches Docker Desktop — safe to call unconditionally, even when local
# containers turn out not to be needed. Returns 1 if no local daemon responds.
resolve_local_docker_host() {
  unset DOCKER_HOST

  local _sock=""
  for _s in "$HOME/.docker/run/docker.sock" "/var/run/docker.sock"; do
    if [[ -S "$_s" ]]; then _sock="$_s"; break; fi
  done

  if [[ -n "$_sock" ]] && DOCKER_HOST="unix://$_sock" docker info >/dev/null 2>&1; then
    export DOCKER_HOST="unix://$_sock"
    return 0
  fi

  return 1
}

# Ensure local Docker daemon is reachable. If not already up, tries to start
# Docker Desktop (macOS only) and waits up to 60 s. Only call this when local
# containers are actually required — it launches Docker Desktop as a side
# effect, which callers that merely want to *probe* should avoid.
ensure_local_docker() {
  resolve_local_docker_host && return 0

  # Daemon not responding — try to start Docker Desktop on macOS
  if [[ "$(uname -s)" == "Darwin" ]] && [[ -d "/Applications/Docker.app" ]]; then
    warn "Docker daemon not running — starting Docker Desktop..."
    open --background -a Docker
    local _elapsed=0
    while [[ $_elapsed -lt 60 ]]; do
      sleep 2
      _elapsed=$((_elapsed + 2))
      if resolve_local_docker_host; then
        # Extra wait: Docker Desktop may still be initializing networking after daemon responds
        info "Docker Desktop ready (${_elapsed}s) — waiting for full init..."
        sleep 5
        ok "Docker Desktop fully ready"
        return 0
      fi
    done
  fi

  err "Docker daemon not accessible. Please start Docker Desktop and retry."
  exit 1
}

# ============================================================
# DEV MODE
# ============================================================
cmd_dev() {
  local infra_only=0 pull_only=0 arg
  for arg in "$@"; do
    case "${arg}" in
      --infra-only) infra_only=1 ;;
      --pull-only) pull_only=1 ;;
    esac
  done

  if [[ ${pull_only} -eq 1 ]]; then
    info "Syncing shared libraries (pull only: nothing is committed or pushed)..."
    "${SCRIPT_DIR}/update_common.sh" --pull-only || warn "Common library sync had issues — continuing anyway"
  else
    info "Syncing shared libraries..."
    "${SCRIPT_DIR}/update_common.sh" || warn "Common library sync had issues — continuing anyway"
  fi

  # A variable a linked module cannot start without (module.json `requiredEnv`) is checked right after the library sync (which
  # brings the module manifests) and before the repo map, the containers and the processes. The back reads back/.env.dev
  # (env-cmd); the shell environment counts too. --infra-only starts no back: no check.
  if [[ ${infra_only} -eq 0 ]]; then
    require_env_file "./back/.env.dev"
    node "${SCRIPT_DIR}/check-required-env.mjs" back --root "${PROJECT_ROOT}" ./back/.env.dev || exit 1
  fi

  ensure_repo_map

  # Ensure dependencies are installed
  if [[ ! -d "./back/node_modules" ]]; then
    info "Installing backend dependencies..."
    (cd back && npm install)
  fi
  if [[ ! -d "./front/node_modules" ]]; then
    info "Installing frontend dependencies..."
    (cd front && npm install)
  fi

  load_env "./back/.env.dev"

  local back_port="${NODE_PORT:-6101}"
  local front_port="${FRONT_PORT:-6100}"
  local compose_project
  compose_project="$(echo "${PROJECT_NAME:-$(basename "${PROJECT_ROOT}")}-dev" | tr '[:upper:]' '[:lower:]')"

  # Activate profiles based on env config
  local compose_profiles=""
  local db_engine
  resolve_db_engine
  db_engine="${DB_ENGINE_NORMALIZED}"
  local needs_local_db=0
  if [[ "${db_engine}" =~ ^(postgres|selfhosted)$ && "${DB_HOST:-localhost}" =~ ^(localhost|127\.|0\.0\.0\.0|db$|postgres$|${PROJECT_NAME}) ]]; then
    compose_profiles="--profile localdb"
    needs_local_db=1
  fi
  if [[ -n "${REDIS_URL:-}" ]]; then
    compose_profiles="${compose_profiles} --profile redis"
  fi

  # SQLite is an in-process file database: no Docker at all unless Redis is requested (REDIS_URL).
  local uses_docker=1
  if [[ "${db_engine}" == "sqlite" && -z "${REDIS_URL:-}" ]]; then
    uses_docker=0
  fi

  if [[ ${uses_docker} -eq 1 ]]; then
    # Point at the local Docker socket if already reachable (clears any inherited
    # ssh:// DOCKER_HOST). Does NOT launch Docker Desktop — that only happens
    # below, and only if local containers (--profile localdb/redis) are needed.
    resolve_local_docker_host || true

    info "Stopping any existing dev containers..."
    docker compose -p "${compose_project}" --env-file ./back/.env.dev -f scripts/docker-compose-dev.yml --profile localdb --profile redis down --remove-orphans 2>/dev/null || true

    # Remove leftover containers with fixed container_name from other compose projects
    for cname in "${PROJECT_NAME}_postgres" "${PROJECT_NAME}_back" "${PROJECT_NAME}_front"; do
      if docker inspect "${cname}" >/dev/null 2>&1; then
        warn "Removing leftover container: ${cname}"
        docker rm -f "${cname}" 2>/dev/null || true
      fi
    done
  fi

  # Kill any leftover processes from a previous run (scoped to this project)
  pkill -f "${PROJECT_ROOT}/back/.*nest" 2>/dev/null || true
  pkill -f "${PROJECT_ROOT}/back/.*node.*dist/main" 2>/dev/null || true
  pkill -f "${PROJECT_ROOT}/front/.*vite" 2>/dev/null || true

  # Ensure ports are free (kill any process holding them, then wait for OS to release)
  for port in "${back_port}" "${front_port}"; do
    local pid_on_port
    pid_on_port=$(lsof -ti ":${port}" -sTCP:LISTEN 2>/dev/null || true)
    if [[ -n "${pid_on_port}" ]]; then
      warn "Killing leftover process on port ${port} (PID ${pid_on_port})"
      kill -9 ${pid_on_port} 2>/dev/null || true
    fi
  done
  # Wait for ports to be actually released (SIGKILL is immediate but the OS socket
  # lingers briefly; nest start --watch crashes on EADDRINUSE if we start too early)
  for port in "${back_port}" "${front_port}"; do
    local _wait=0
    while lsof -ti ":${port}" -sTCP:LISTEN >/dev/null 2>&1; do
      _wait=$((_wait + 1))
      if [[ $_wait -ge 10 ]]; then
        warn "Port ${port} still in use after 10s — continuing anyway"
        break
      fi
      sleep 1
    done
  done

  if [[ -n "${compose_profiles}" ]]; then
    info "Starting dev infrastructure..."
    # Local containers are actually needed here — launch Docker Desktop if necessary.
    ensure_local_docker
    local _up_attempts=0
    until docker compose -p "${compose_project}" --env-file ./back/.env.dev -f scripts/docker-compose-dev.yml ${compose_profiles} up -d; do
      _up_attempts=$((_up_attempts + 1))
      if [[ $_up_attempts -ge 3 ]]; then
        err "docker compose up failed after ${_up_attempts} attempts — is Docker Desktop running?"
        exit 1
      fi
      warn "docker compose up failed (attempt ${_up_attempts}/3), retrying in 5s..."
      sleep 5
      ensure_local_docker
    done
  else
    info "No local infrastructure needed, skipping containers"
  fi

  if [[ "${db_engine}" == "sqlite" ]]; then
    ok "Using SQLite (${DB_PATH:-data/${PROJECT_NAME}.db}), no database container"
  elif [[ ${needs_local_db} -eq 1 ]]; then
    local pg_container="${PROJECT_NAME}_postgres"
    wait_for_postgres "${pg_container}"
  else
    ok "Using remote database (${DB_HOST}:${DB_PORT}), skipping local Postgres"
  fi

  if [[ ${infra_only} -eq 1 && ${uses_docker} -eq 0 ]]; then
    ok "Nothing to start: SQLite runs inside the back process and Redis is not configured (--infra-only has no effect)"
    return
  fi

  if [[ ${infra_only} -eq 1 ]]; then
    ok "Infrastructure is running (infra-only mode)"
    echo ""
    if [[ "${db_engine}" == "sqlite" ]]; then
      echo "  SQLite   : ${DB_PATH:-data/${PROJECT_NAME}.db} (file, no container)"
    elif [[ ${needs_local_db} -eq 1 ]]; then
      echo "  Postgres : localhost:${DB_PORT}"
    else
      echo "  Postgres : ${DB_HOST}:${DB_PORT} (remote)"
    fi
    if docker ps --format '{{.Names}}' | grep -q "${PROJECT_NAME}_redis"; then
      echo "  Redis    : localhost:${REDIS_PORT:-6379}"
    fi
    echo ""
    return
  fi

  back_pid=0
  front_pid=0
  extra_pid=0
  shutting_down=0
  # Copied out of the function-local scope: cleanup_dev also runs from the EXIT
  # trap, which fires AFTER this function has returned and its locals are gone
  # (under `set -u` that is an "unbound variable" abort mid-shutdown).
  cleanup_compose_project="${compose_project}"
  cleanup_compose_profiles="${compose_profiles}"

  cleanup_dev() {
    if [[ ${shutting_down} -eq 1 ]]; then return; fi
    shutting_down=1
    echo ""
    warn "Shutting down dev environment..."
    # Send SIGTERM to each process and all its children
    for pid in ${extra_pid} ${front_pid} ${back_pid}; do
      if [[ ${pid} -gt 0 ]] && kill -0 ${pid} 2>/dev/null; then
        pkill -TERM -P ${pid} 2>/dev/null || true
        kill -TERM ${pid} 2>/dev/null || true
      fi
    done
    # Wait up to 6s for graceful exit, then SIGKILL
    local _elapsed=0
    while [[ ${_elapsed} -lt 6 ]]; do
      local _alive=0
      for pid in ${back_pid} ${front_pid} ${extra_pid}; do
        [[ ${pid} -gt 0 ]] && kill -0 ${pid} 2>/dev/null && _alive=1
      done
      [[ ${_alive} -eq 0 ]] && break
      sleep 1
      _elapsed=$((_elapsed + 1))
    done
    for pid in ${extra_pid} ${front_pid} ${back_pid}; do
      if [[ ${pid} -gt 0 ]] && kill -0 ${pid} 2>/dev/null; then
        pkill -KILL -P ${pid} 2>/dev/null || true
        kill -KILL ${pid} 2>/dev/null || true
      fi
    done
    cd "${PROJECT_ROOT}"
    if [[ -n "${cleanup_compose_profiles}" ]]; then
      docker compose -p "${cleanup_compose_project}" --env-file ./back/.env.dev -f scripts/docker-compose-dev.yml ${cleanup_compose_profiles} down
    fi
    ok "Dev environment stopped"
  }
  trap cleanup_dev INT TERM EXIT

  # -- Start backend --
  local log_dir="${PROJECT_ROOT}/logs"
  mkdir -p "${log_dir}"
  local back_log="${log_dir}/back-dev.log"
  local front_log="${log_dir}/front-dev.log"
  info "Starting backend (watch mode)... (log: ${back_log})"
  cd back
  # Redirect stdin so the process doesn't compete for terminal input.
  # Tee output to a log file so it can be inspected after the fact (terminal scrollback is lost on restart).
  # Process substitution (not a pipe) so $! below still captures npm's own PID,
  # which cleanup_dev relies on to find and kill the whole process tree.
  # --trace-deprecation: the back's node process prints the full stack of each deprecation warning (front untouched).
  local back_node_options="${NODE_OPTIONS:-}"
  if [[ "${TRACE_DEPRECATION:-0}" == "1" ]]; then
    back_node_options="--trace-deprecation ${back_node_options}"
    info "Back runs with --trace-deprecation"
  fi
  NODE_OPTIONS="${back_node_options}" npm run start:dev </dev/null > >(tee "${back_log}") 2>&1 &
  back_pid=$!
  cd "${PROJECT_ROOT}"

  # Wait for backend to be ready (listening on port)
  info "Waiting for backend on port ${back_port}..."
  local elapsed=0
  local max_wait=300
  while ! lsof -i ":${back_port}" -sTCP:LISTEN >/dev/null 2>&1; do
    # Check if backend process died
    if ! kill -0 ${back_pid} 2>/dev/null; then
      err "Backend process exited unexpectedly"
      cleanup_dev
      exit 1
    fi
    sleep 1
    elapsed=$((elapsed + 1))
    if [[ ${elapsed} -ge ${max_wait} ]]; then
      err "Backend did not start within ${max_wait}s"
      cleanup_dev
      exit 1
    fi
  done
  ok "Backend is ready (${elapsed}s) — http://localhost:${back_port}"

  # -- Start frontend --
  info "Starting frontend (vite)... (log: ${front_log})"
  cd front
  MODE=dev npm run dev </dev/null > >(tee "${front_log}") 2>&1 &
  front_pid=$!
  cd "${PROJECT_ROOT}"

  # Wait for frontend to be ready (listening on port)
  info "Waiting for frontend on port ${front_port}..."
  elapsed=0
  max_wait=30
  while ! lsof -i ":${front_port}" -sTCP:LISTEN >/dev/null 2>&1; do
    if ! kill -0 ${front_pid} 2>/dev/null; then
      err "Frontend process exited unexpectedly"
      cleanup_dev
      exit 1
    fi
    sleep 1
    elapsed=$((elapsed + 1))
    if [[ ${elapsed} -ge ${max_wait} ]]; then
      err "Frontend did not start within ${max_wait}s"
      cleanup_dev
      exit 1
    fi
  done
  ok "Frontend is ready (${elapsed}s) — http://localhost:${front_port}"

  # -- Extra dev services hook (opt-in, per-project) --
  # Same pattern as BACK_BUILD_HOOK in deploy-full.sh: a project-owned executable started
  # after back + front with the dev env already loaded (NODE_PORT, …), stopped with them.
  # A project can use it to start a local runner. Missing or non-executable = strict no-op.
  local extra_hook="${DEV_SERVICES_HOOK:-./scripts-local/dev-services.sh}"
  local extra_log="${PROJECT_ROOT}/logs/dev-services.log"
  if [[ -x "${extra_hook}" ]]; then
    info "Starting extra dev services (${extra_hook})... (log: ${extra_log})"
    "${extra_hook}" </dev/null > >(tee "${extra_log}") 2>&1 &
    extra_pid=$!
  fi
  echo ""
  ok "Dev environment is fully running"
  echo ""
  echo "  Backend  : http://localhost:${back_port}  (log: ${back_log})"
  echo "  Frontend : http://localhost:${front_port}  (log: ${front_log})"
  echo ""
  echo "  Press Ctrl+C to stop everything"
  echo ""

  # Block until Ctrl+C or a process dies (polling avoids wait being interrupted by Enter/ESC)
  while true; do
    if ! kill -0 ${back_pid} 2>/dev/null; then
      if [[ ${shutting_down} -eq 0 ]]; then
        echo ""
        err "Backend exited unexpectedly — check the output above."
      fi
      break
    fi
    if ! kill -0 ${front_pid} 2>/dev/null; then
      if [[ ${shutting_down} -eq 0 ]]; then
        echo ""
        err "Frontend exited unexpectedly — check the output above."
      fi
      break
    fi
    sleep 1
  done
}

# migrations_enabled_for_target <back_env_file> <cli args...>
# Returns 0 (run migrations) only if --migrate was passed AND the target's
# DB_SCHEMA_MODE is not sync. See the DB migrations note in the usage header above for why both conditions matter.
migrations_enabled_for_target() {
  local env_file="$1"
  shift
  local a migrate_flag=0
  for a in "$@"; do
    [[ "${a}" == "--migrate" ]] && migrate_flag=1
  done
  if [[ "${migrate_flag}" -ne 1 ]]; then
    return 1
  fi
  # DB_SCHEMA_MODE: docs in modules_shared/database/README.md, "Schema management". Unset = the back's default for a deployed
  # (NODE_ENV=production) back: no synchronize, so the migrations are the schema authority and may run.
  local mode_raw
  mode_raw="$(grep -E '^DB_SCHEMA_MODE=' "${env_file}" 2>/dev/null | tail -1 | cut -d'=' -f2- | tr -d $'"\'' | tr '[:upper:]' '[:lower:]' | tr -d ' ')"
  case "${mode_raw}" in
    sync)
      warn "DB_SCHEMA_MODE=sync in ${env_file} — skipping migrations even though --migrate was passed (synchronize manages the schema; use DB_SCHEMA_MODE=migrations or manual if migrations should run)."
      return 1
      ;;
    migrations|manual)
      return 0
      ;;
    "") return 0 ;;
    *)
      warn "DB_SCHEMA_MODE=${mode_raw} in ${env_file} is not one of sync|migrations|manual (the back refuses to start with it) — skipping migrations."
      return 1
      ;;
  esac
}

# Splits `--no-update-common` out of the arguments forwarded to deploy-full.sh / migrations.
# Sets SKIP_UPDATE_COMMON (1 when the flag or the env var asks to skip) and DEPLOY_ARGS (the remaining arguments).
split_deploy_args() {
  DEPLOY_ARGS=()
  SKIP_UPDATE_COMMON="${SKIP_UPDATE_COMMON:-0}"
  RUN_SKIP_MIGRATIONS=0
  local a has_build=0 has_deploy=0 has_migrate=0 git_branch="" git_tag="" want=""
  for a in "$@"; do
    if [[ -n "${want}" ]]; then   # value of a `--branch <name>` / `--git-tag <name>` given as two words
      if [[ "${want}" == "branch" ]]; then git_branch="${a}"; else git_tag="${a}"; fi
      want=""
      continue
    fi
    case "${a}" in
      --no-update-common) SKIP_UPDATE_COMMON=1; continue ;;
      --branch) want="branch"; continue ;;
      --branch=*) git_branch="${a#*=}"; continue ;;
      --git-tag) want="tag"; continue ;;
      --git-tag=*) git_tag="${a#*=}"; continue ;;
      --build|--push) has_build=1 ;;
      --deploy) has_deploy=1 ;;
      --migrate) has_migrate=1 ;;
    esac
    DEPLOY_ARGS+=("${a}")
  done
  if [[ -n "${want}" ]]; then
    err "--$([[ "${want}" == "tag" ]] && echo git-tag || echo branch) needs a name (e.g. --$([[ "${want}" == "tag" ]] && echo git-tag || echo branch) <name>); nothing was deployed."
    exit 1
  fi
  resolve_git_ref "${git_branch}" "${git_tag}" "${has_migrate}"
  # Registry-mode phases (deploy-full.sh): a run that only ships an already built tag has no use for the library sync; a run that
  # only builds/pushes touches no host, so no migration either.
  if [[ "${has_deploy}" -eq 1 && "${has_build}" -eq 0 ]]; then
    SKIP_UPDATE_COMMON=1
  fi
  if [[ "${has_build}" -eq 1 && "${has_deploy}" -eq 0 ]]; then
    RUN_SKIP_MIGRATIONS=1
  fi
}

# `--branch <name>` / `--git-tag <name>` (args: branch, tag, whether --migrate was passed; either name may be empty): validates the
# name and hands it to deploy-full.sh as DEPLOY_GIT_REF + DEPLOY_GIT_REF_KIND, which deploys that ref from a clean temporary clone.
# Exits 1 (nothing deployed) when both are given, the name is not a valid git ref name, or --migrate is asked (the migrations run
# from the working copy, which is not what the ref ships). The library sync is skipped: the ref records its own library commits.
resolve_git_ref() {
  local branch="$1" tag="$2" has_migrate="$3" name kind
  unset DEPLOY_GIT_REF DEPLOY_GIT_REF_KIND
  [[ -n "${branch}" || -n "${tag}" ]] || return 0
  if [[ -n "${branch}" && -n "${tag}" ]]; then
    err "--branch and --git-tag are exclusive (got --branch ${branch} and --git-tag ${tag}); nothing was deployed."
    exit 1
  fi
  if [[ -n "${branch}" ]]; then name="${branch}"; kind="branch"; else name="${tag}"; kind="tag"; fi
  if [[ "${name}" == -* ]] || ! git check-ref-format "refs/$([[ "${kind}" == "tag" ]] && echo tags || echo heads)/${name}"; then
    err "'${name}' is not a valid git ${kind} name; nothing was deployed."
    exit 1
  fi
  if [[ "${has_migrate}" -eq 1 ]]; then
    err "--migrate cannot be combined with --${kind/tag/git-tag}: the migrations would run from the working copy, not from ${kind} ${name}. Deploy it without --migrate; nothing was deployed."
    exit 1
  fi
  export DEPLOY_GIT_REF="${name}" DEPLOY_GIT_REF_KIND="${kind}"
  SKIP_UPDATE_COMMON=1
  info "Deploying git ${kind} ${name} from a clean clone (the working copy is not touched, the library sync is skipped)"
}

# Phases measured here are handed to deploy-full.sh, which prints them in its timing summary (lib/deploy-timing.sh).
export DEPLOY_STARTED_AT="${DEPLOY_STARTED_AT:-$(date +%s)}"

# Appends "<label>=<seconds since <start>>" to DEPLOY_TIMINGS (exported for deploy-full.sh).
record_deploy_timing() {
  export DEPLOY_TIMINGS="${DEPLOY_TIMINGS:+${DEPLOY_TIMINGS};}$1=$(( $(date +%s) - $2 ))"
}

# Syncs the shared libraries (commit + push) unless --no-update-common / SKIP_UPDATE_COMMON=1. After a clean sync the
# library mounts sit on origin/main: DEPLOY_LIBS_SYNCED=1 tells deploy-full.sh not to fetch them a second time.
# Arg: the back env file of the deploy (assert_shared_cores_published).
maybe_update_common() {
  if [[ "${SKIP_UPDATE_COMMON}" == "1" ]]; then
    info "Skipping shared library sync (--no-update-common)"
    return 0
  fi
  info "Syncing shared libraries..."
  local t0
  t0="$(date +%s)"
  if "${SCRIPT_DIR}/update_common.sh"; then
    export DEPLOY_LIBS_SYNCED=1
  else
    warn "Common library sync had issues — continuing anyway"
  fi
  record_deploy_timing "update_common.sh (library sync)" "${t0}"
  assert_shared_cores_published "$1"
}

# With DEPLOY_FROM_MAIN, the deploy ships origin/main, while the sync above commits on the branch checked out here: a shared core it updated
# would not be in what ships. Exits 1 on that, before any migration or build, and says what to publish (never does it: publishing
# `main` is the user's). Only the shared cores: another library commit that main does not record yet is no reason to stop.
assert_shared_cores_published() {
  local from_main missing branch core there here
  # shellcheck disable=SC1090 # the env file of the deployment, sourced as deploy-full.sh does
  from_main="$(set +eu; source "$1" >/dev/null 2>&1; printf '%s' "${DEPLOY_FROM_MAIN:-}" | tr '[:upper:]' '[:lower:]')"
  [[ "${from_main}" =~ ^(1|true|on|yes)$ ]] || return 0
  git fetch -q origin main 2>/dev/null || return 0   # no network: the deploy itself says it
  missing="$(vx_cores_unpublished origin/main)"
  [[ -n "${missing}" ]] || return 0
  branch="$(git branch --show-current)"
  err "This deploy ships origin/main, which does not have the shared cores of ${branch:-this checkout} yet:"
  while read -r core there here; do err "  ${core}: origin/main has ${there}, ${branch:-this checkout} has ${here}"; done <<< "${missing}"
  if [[ -n "${branch}" ]] && git merge-base --is-ancestor origin/main HEAD; then
    err "Publish ${branch} on main ($(git rev-list --count origin/main..HEAD) commit(s), listed below), then run the same command again:"
    if [[ "${branch}" == main ]]; then err "  git push origin main"; else err "  git push origin ${branch} ${branch}:main"; fi
    git --no-pager log --oneline --max-count=15 origin/main..HEAD >&2
  else
    err "Merge ${branch:-it} into main and push main, then run the same command again."
  fi
  err "Nothing was deployed. (--no-update-common skips the library sync and this check.)"
  exit 1
}

# Runs migrate-db.sh (args: env file, label) and records its duration. The variables the linked modules require
# (module.json `requiredEnv`) are checked first against that env file (file only: it is what ships): a migration must not
# run against a database the app then refuses to start on (deploy-full.sh checks again, after this).
run_deploy_migrations() {
  local t0
  node "${SCRIPT_DIR}/check-required-env.mjs" back --root "${PROJECT_ROOT}" --no-process-env "$1" || exit 1
  t0="$(date +%s)"
  info "Running database migrations ($2)..."
  BACK_ENV_FILE="$1" "${SCRIPT_DIR}/migrate-db.sh" \
    || { err "Migration failed — aborting deployment"; exit 1; }
  record_deploy_timing "migrations (migrate-db.sh)" "${t0}"
}

# ============================================================
# PREPROD MODE
# ============================================================
cmd_preprod() {
  split_deploy_args "$@"
  set -- ${DEPLOY_ARGS[@]+"${DEPLOY_ARGS[@]}"}
  harden_preflight "./back/.env.preprod"
  override_preflight "./back/.env.preprod"
  maybe_update_common "./back/.env.preprod"

  if [[ ! -f "${SCRIPT_DIR}/deploy-full.sh" ]]; then
    err "deploy-full.sh not found in scripts/"
    exit 1
  fi

  local back_env="./back/.env.preprod"
  local front_env
  if [[ -f "./front/.env.preprod" ]]; then
    front_env="./front/.env.preprod"
  else
    front_env="./front/.env"
    warn "front/.env.preprod not found — using front/.env"
  fi

  if [[ "$*" == *"--target=front"* || "${RUN_SKIP_MIGRATIONS}" -eq 1 || ! -f "${SCRIPT_DIR}/migrate-db.sh" ]]; then
    :
  elif migrations_enabled_for_target "${back_env}" "$@"; then
    run_deploy_migrations "${back_env}" "preprod: ${back_env}"
  else
    info "Skipping database migrations (pass --migrate to run them; also auto-skipped if DB_SCHEMA_MODE=sync in ${back_env})."
  fi

  info "Launching preprod deployment (back: ${back_env}, front: ${front_env})..."
  BACK_ENV_FILE="${back_env}" FRONT_ENV_FILE="${front_env}" \
    exec "${SCRIPT_DIR}/deploy-full.sh" "$@"
}

# ============================================================
# PROD MODE
# ============================================================
cmd_prod() {
  split_deploy_args "$@"
  set -- ${DEPLOY_ARGS[@]+"${DEPLOY_ARGS[@]}"}
  harden_preflight "./back/.env"
  override_preflight "./back/.env"
  maybe_update_common "./back/.env"

  if [[ ! -f "${SCRIPT_DIR}/deploy-full.sh" ]]; then
    err "deploy-full.sh not found in scripts/"
    exit 1
  fi

  if [[ "$*" == *"--target=front"* || "${RUN_SKIP_MIGRATIONS}" -eq 1 || ! -f "${SCRIPT_DIR}/migrate-db.sh" ]]; then
    :
  elif migrations_enabled_for_target "./back/.env" "$@"; then
    run_deploy_migrations "./back/.env" "prod: ./back/.env"
  else
    info "Skipping database migrations (pass --migrate to run them; also auto-skipped if DB_SCHEMA_MODE=sync in ./back/.env)."
  fi

  info "Launching production deployment..."
  exec "${SCRIPT_DIR}/deploy-full.sh" "$@"
}

# ============================================================
# ROLLBACK
# ============================================================
# rollback <preprod|prod> [--restore-db] [--target=all|back|front]
# Same env files as the matching deploy; deploy-full.sh --rollback does the work. Never syncs libraries, builds or
# updates submodules.
cmd_rollback() {
  local env_name="${1:-}"
  [[ $# -gt 0 ]] && shift
  local back_env front_env
  case "${env_name}" in
    preprod)
      back_env="./back/.env.preprod"
      if [[ -f "./front/.env.preprod" ]]; then front_env="./front/.env.preprod"; else front_env="./front/.env"; fi
      ;;
    prod)
      back_env="./back/.env"
      front_env="./front/.env"
      ;;
    *)
      err "Usage: ./scripts/run.sh rollback <preprod|prod> [--restore-db] [--target=all|back|front]"
      exit 1
      ;;
  esac

  local a
  for a in "$@"; do
    case "${a}" in
      --restore-db|--target=all|--target=back|--target=front) ;;
      *) err "Unknown rollback option: ${a}"; exit 1 ;;
    esac
  done

  if [[ ! -f "${SCRIPT_DIR}/deploy-full.sh" ]]; then
    err "deploy-full.sh not found in scripts/"
    exit 1
  fi

  harden_preflight "${back_env}"
  override_preflight "${back_env}"

  info "Rolling back ${env_name} to the previous version (back: ${back_env}, front: ${front_env})..."
  BACK_ENV_FILE="${back_env}" FRONT_ENV_FILE="${front_env}" \
    exec "${SCRIPT_DIR}/deploy-full.sh" --rollback "$@"
}

# ============================================================
# STOP
# ============================================================
cmd_stop() {
  local target="${1:-all}"

  case "${target}" in
    dev)
      load_env "./back/.env.dev"
      unset DOCKER_HOST
      for _s in "$HOME/.docker/run/docker.sock" "/var/run/docker.sock"; do
        if [[ -S "$_s" ]] && DOCKER_HOST="unix://$_s" docker info >/dev/null 2>&1; then
          export DOCKER_HOST="unix://$_s"; break
        fi
      done
      local stop_project
      stop_project="$(echo "${PROJECT_NAME:-$(basename "${PROJECT_ROOT}")}-dev" | tr '[:upper:]' '[:lower:]')"
      local stop_profiles=""
      [[ -n "${REDIS_URL:-}" ]] && stop_profiles="--profile redis"
      info "Stopping dev environment..."
      docker compose -p "${stop_project}" --env-file ./back/.env.dev -f scripts/docker-compose-dev.yml ${stop_profiles} down 2>/dev/null || true
      # Kill any lingering nest/vite processes for this project
      pkill -f "env-cmd -f .env.dev nest" 2>/dev/null || true
      pkill -f "vite.*--port" 2>/dev/null || true
      ok "Dev environment stopped"
      ;;
    preprod)
      if [[ -f "./back/.env.preprod" ]]; then
        load_env "./back/.env.preprod"
      fi
      info "Stopping preprod environment..."
      docker compose -p "${PROJECT_NAME:-app}_preprod" \
        -f scripts/docker-compose-preprod.yml down 2>/dev/null || true
      ok "Preprod environment stopped"
      ;;
    all)
      cmd_stop dev
      cmd_stop preprod
      ;;
    *)
      err "Unknown target: ${target}. Use: dev, preprod, or all"
      exit 1
      ;;
  esac
}

# ============================================================
# STATUS
# ============================================================
cmd_status() {
  unset DOCKER_HOST
  for _s in "$HOME/.docker/run/docker.sock" "/var/run/docker.sock"; do
    if [[ -S "$_s" ]] && DOCKER_HOST="unix://$_s" docker info >/dev/null 2>&1; then
      export DOCKER_HOST="unix://$_s"; break
    fi
  done
  echo ""
  printf "${CYAN}%-12s %-40s %s${NC}\n" "MODE" "CONTAINER" "STATUS"
  echo "────────────────────────────────────────────────────────────────"

  # Dev containers
  if [[ -f "./back/.env.dev" ]]; then
    load_env "./back/.env.dev" 2>/dev/null || true
    local status_project
    status_project="$(echo "${PROJECT_NAME:-$(basename "${PROJECT_ROOT}")}-dev" | tr '[:upper:]' '[:lower:]')"
    local status_profiles=""
    [[ -n "${REDIS_URL:-}" ]] && status_profiles="--profile redis"
    local dev_containers
    dev_containers=$(docker compose -p "${status_project}" --env-file ./back/.env.dev -f scripts/docker-compose-dev.yml ${status_profiles} ps --format '{{.Name}}\t{{.Status}}' 2>/dev/null || true)
    if [[ -n "${dev_containers}" ]]; then
      while IFS=$'\t' read -r name status; do
        printf "%-12s %-40s %s\n" "dev" "${name}" "${status}"
      done <<< "${dev_containers}"
    fi
    # Check for running nest/vite processes
    if pgrep -f "env-cmd -f .env.dev nest" >/dev/null 2>&1; then
      printf "%-12s %-40s %s\n" "dev" "nest (watch)" "running"
    fi
    if pgrep -f "vite" >/dev/null 2>&1; then
      printf "%-12s %-40s %s\n" "dev" "vite (front)" "running"
    fi
  fi

  # Preprod containers
  if [[ -f "./back/.env.preprod" ]]; then
    load_env "./back/.env.preprod" 2>/dev/null || true
  fi
  local preprod_containers
  preprod_containers=$(docker compose -p "${PROJECT_NAME:-app}_preprod" \
    -f scripts/docker-compose-preprod.yml ps --format '{{.Name}}\t{{.Status}}' 2>/dev/null || true)
  if [[ -n "${preprod_containers}" ]]; then
    while IFS=$'\t' read -r name status; do
      printf "%-12s %-40s %s\n" "preprod" "${name}" "${status}"
    done <<< "${preprod_containers}"
  fi

  echo ""
}

# ============================================================
# MAIN
# ============================================================
usage() {
  echo "Usage: ./scripts/run.sh <command> [options]"
  echo ""
  echo "Commands:"
  echo "  dev [--infra-only] [--pull-only]"
  echo "                           Start dev environment; --pull-only: the library sync only pulls (no commit, no push)"
  echo "  --trace-deprecation      Global flag: back under node --trace-deprecation (alone = dev)"
  echo "  preprod [--target=...] [--migrate] [--no-update-common] [--no-auto-rollback]"
  echo "                           Deploy to preprod via deploy-full.sh (back/.env.preprod + front/.env.preprod)"
  echo "  prod [--target=...] [--migrate] [--no-update-common] [--no-auto-rollback]"
  echo "                           Deploy to prod via deploy-full.sh (back/.env + front/.env)"
  echo "                           --no-update-common (or SKIP_UPDATE_COMMON=1) skips the shared library sync"
  echo "                           Registry mode (DEPLOY_REGISTRY): --build [--push] | --deploy --tag=<tag> (see deploy-full.sh --help)"
  echo "  --branch <name> | --git-tag <name>"
  echo "                           preprod|prod option: deploy that git branch (origin/<name>) or tag from a clean temporary clone"
  echo "                           instead of the working copy (never switched); no library sync, --migrate refused; exclusive."
  echo "                           (--tag=<tag> stays the image tag of registry mode)"
  echo "  --harden                 preprod|prod|rollback option (any position, e.g. \`prod --harden --migrate\`, \`--harden prod\`):"
  echo "                           use the hardened compose profile scripts/docker-compose-hardened.yml; same as"
  echo "                           COMPOSE_FILE_NAME=scripts/docker-compose-hardened.yml (still works). Refused when that file is"
  echo "                           missing or COMPOSE_FILE_NAME names another file; never falls back to the default compose file"
  echo "  COMPOSE_OVERRIDE_FILE    (back/.env*) project compose override merged on top of the compose file (default"
  echo "                           scripts-local/docker-compose.override.yml when it exists; empty = none). A missing explicit file"
  echo "                           refuses to start (exit 1, before the library sync); see deploy-full.sh --help"
  echo "  rollback <preprod|prod> [--restore-db] [--target=all|back|front]"
  echo "                           Swap back to the previous deployed version (no build, no library sync);"
  echo "                           --restore-db restores the SQLite backup taken before the current version"
  echo "  stop [dev|preprod|all]   Stop environment(s)"
  echo "  status                   Show running services"
  echo ""
}

# `--trace-deprecation` is a global flag (any position); alone it means `dev`.
TRACE_DEPRECATION=0
# `--harden` is a global flag too (any position, like `--trace-deprecation`): only preprod|prod|rollback accept it.
HARDEN_FLAG=0
_run_args=()
for _arg in "$@"; do
  if [[ "${_arg}" == "--trace-deprecation" ]]; then
    TRACE_DEPRECATION=1
  elif [[ "${_arg}" == "--harden" ]]; then
    HARDEN_FLAG=1
  else
    _run_args+=("${_arg}")
  fi
done
set -- ${_run_args[@]+"${_run_args[@]}"}
if [[ $# -lt 1 && "${TRACE_DEPRECATION}" == "1" ]]; then
  set -- dev
fi
export TRACE_DEPRECATION

if [[ $# -lt 1 ]]; then
  usage
  exit 1
fi

COMMAND="$1"
shift

if [[ "${HARDEN_FLAG}" == "1" ]]; then
  case "${COMMAND}" in
    preprod|prod|rollback) export DEPLOY_HARDEN=1 ;;
    -h|--help|help) ;;
    *)
      err "--harden only applies to preprod, prod and rollback (got: ${COMMAND}); nothing was started."
      exit 1
      ;;
  esac
fi

case "${COMMAND}" in
  dev)     cmd_dev "$@" ;;
  preprod) cmd_preprod "$@" ;;
  prod)    cmd_prod "$@" ;;
  rollback) cmd_rollback "$@" ;;
  stop)    cmd_stop "$@" ;;
  status)  cmd_status "$@" ;;
  -h|--help|help)
    usage
    ;;
  *)
    err "Unknown command: ${COMMAND}"
    usage
    exit 1
    ;;
esac
