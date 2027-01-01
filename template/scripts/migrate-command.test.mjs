/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
//
// lib/migrate-command.sh: when migrate-db.sh may create the schema. Run: node --test scripts/migrate-command.test.mjs

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { SCRIPTS_DIR } from './deploy-test-kit.mjs';

const LIB = path.join(SCRIPTS_DIR, 'lib/migrate-command.sh');

/** Runs the command in `sh`, as the container does, with a `psql` giving `answer` (or failing) and an `npx` that only says what it was asked. */
function run(answer, psqlStatus = 0) {
  const bin = mkdtempSync(path.join(tmpdir(), 'migrate-command-'));
  try {
    writeFileSync(path.join(bin, 'psql'), `#!/bin/sh\nprintf '%s' '${answer}'\nexit ${psqlStatus}\n`);
    writeFileSync(path.join(bin, 'npx'), '#!/bin/sh\necho "npx $*"\n');
    for (const name of ['psql', 'npx']) chmodSync(path.join(bin, name), 0o755);
    const command = spawnSync('bash', ['-c', `source "${LIB}"; mc_migrate_command`], { encoding: 'utf8' }).stdout;
    return spawnSync('sh', ['-c', command], { env: { PATH: `${bin}:${process.env.PATH}`, DB_PASSWORD: 'x', DATABASE_URL: 'postgres://db' }, encoding: 'utf8' });
  } finally {
    rmSync(bin, { recursive: true });
  }
}

test('creates the schema only when there is no table at all', () => {
  const empty = run('0');
  assert.equal(empty.status, 0, empty.stderr);
  assert.match(empty.stdout, /schema:sync[\s\S]*migration:run/);
  for (const tables of ['1', '10', '147']) {
    const live = run(tables);
    assert.equal(live.status, 0, live.stderr);
    assert.doesNotMatch(live.stdout, /schema:sync/);
    assert.match(live.stdout, /migration:run/);
  }
});

test('changes nothing when the database does not answer, or answers anything else', () => {
  for (const r of [run('', 2), run('0', 2), run(''), run('ERROR'), run('-1')]) {
    assert.notEqual(r.status, 0);
    assert.doesNotMatch(r.stdout, /npx/);
  }
});

test('migrate-db.sh runs this command on both paths, and judges the schema nowhere else', () => {
  const script = readFileSync(path.join(SCRIPTS_DIR, 'migrate-db.sh'), 'utf8').replace(/^#.*$/gm, '');
  assert.equal(script.match(/\$\{MIGRATE_COMMAND\}/g)?.length, 2);
  assert.ok(!/schema:sync|to_regclass/.test(script));
});
