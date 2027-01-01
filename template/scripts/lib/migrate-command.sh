# VXFramework
#
# Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
# SPDX-License-Identifier: MIT
#
# Licensed under the MIT License. See LICENSE in the project root.
#
# What migrate-db.sh runs in the back container (`sh -c`), sourced by it. Tests: scripts/migrate-command.test.mjs

# The schema is created from the entities only in a database whose `public` schema holds no table at all. It used to be judged on one table of one
# app: everywhere else `schema:sync` ran on a live database, where it drops what the entities no longer have. A database that does not answer, or
# answers anything but a number, stops here.
mc_migrate_command() {
  cat <<'COMMAND'
set -e
TABLES=$(PGPASSWORD="${DB_PASSWORD}" psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -Atc "select count(*) from pg_catalog.pg_tables where schemaname = 'public'")
case "${TABLES}" in
  0)
    echo 'No table yet: creating the schema from the entities, once'
    npx typeorm schema:sync -d dist/config/Datasource.js
    ;;
  ''|*[!0-9]*)
    echo 'Cannot tell whether the database is empty: nothing was changed' >&2
    exit 1
    ;;
esac
npx typeorm -d dist/config/Datasource.js migration:run
COMMAND
}
