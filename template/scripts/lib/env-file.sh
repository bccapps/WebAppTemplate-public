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
# load_env_file <file> [--no-export]: the variables of an env file, read as data by lib/env-file.mjs (which owns the rules): nothing of the file
# is ever run. Use it instead of `source <env file>`. Returns 1, nothing set, when the file is refused (the reason is on stderr).

__EF_READER="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/env-file.mjs"

load_env_file() {
  # The names of these locals cannot be those of the file (env-file.mjs leaves `__*` out).
  local __ef_name __ef_value __ef_complete=0
  while IFS= read -r -d '' __ef_name; do
    if [[ -z "${__ef_name}" ]]; then __ef_complete=1; break; fi
    IFS= read -r -d '' __ef_value || break
    printf -v "${__ef_name}" '%s' "${__ef_value}"
    # shellcheck disable=SC2163
    [[ "${2:-}" == "--no-export" ]] || export "${__ef_name}"
  done < <(node "${__EF_READER}" "$1")
  [[ "${__ef_complete}" == 1 ]]
}
