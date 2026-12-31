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
# Two guards of deploy-full.sh. SOURCED by it, after lib/deploy-report.sh (`err`).
#
#   dg_wrangler <command…>        runs the Cloudflare publishing tool with the variables it uses and no other: deploy-full.sh
#                                 exports the whole back env file (database, JWT, payment keys), and this tool comes from npm.
#   dg_assert_redis_password <compose file>
#                                 exits 1 when Redis would be published on another address than the loopback without a
#                                 password (INFRA_BIND, REDIS_PASSWORD): sessions, locks and queues would be open to anyone.

# HOME: npm cache and the global `wrangler login`. The Windows names are what Node needs there to start.
DG_WRANGLER_ENV=(
  PATH HOME USER LOGNAME LANG LC_ALL TERM TMPDIR TMP TEMP CI NO_COLOR FORCE_COLOR XDG_CONFIG_HOME XDG_CACHE_HOME
  HTTP_PROXY HTTPS_PROXY NO_PROXY http_proxy https_proxy no_proxy NODE_EXTRA_CA_CERTS NPM_CONFIG_CACHE NPM_CONFIG_REGISTRY
  CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID WRANGLER_SEND_METRICS WRANGLER_LOG
  SYSTEMROOT SystemRoot COMSPEC ComSpec PATHEXT APPDATA LOCALAPPDATA USERPROFILE
)

dg_wrangler() {
  local name kept=()
  for name in "${DG_WRANGLER_ENV[@]}"; do
    if [[ -n "${!name:-}" ]]; then kept+=("${name}=${!name}"); fi
  done
  env -i "${kept[@]}" "$@"
}

dg_assert_redis_password() {
  local compose="$1" bind="${INFRA_BIND:-127.0.0.1}"
  if [[ -n "${REDIS_PASSWORD:-}" ]]; then return 0; fi
  case "${bind}" in 127.*|localhost|::1|"[::1]") return 0 ;; esac
  # Only a file that publishes Redis on INFRA_BIND is concerned.
  grep -Eq '^[^#]*INFRA_BIND.*REDIS_PORT' "${compose}" 2>/dev/null || return 0
  err "REDIS_PASSWORD is empty while INFRA_BIND=${bind} publishes Redis outside this machine. Set REDIS_PASSWORD in the back env file, or INFRA_BIND=127.0.0.1. Nothing was deployed."
  exit 1
}
