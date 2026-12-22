/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// lib/deploy-report.sh: the recap a failed deploy ends with. Run: node --test deploy-report.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const LIB = path.join(path.dirname(fileURLToPath(import.meta.url)), 'lib/deploy-report.sh');
const sh = (body) => spawnSync('bash', ['-c', `set -euo pipefail\nsource '${LIB}'\ntrap 'dr_report "$?"' EXIT\n${body}`], { encoding: 'utf8' });

test('a success prints no recap', () => {
  const r = sh('dr_step x; dr_run echo ok');
  assert.equal(r.status, 0);
  assert.equal(r.stdout, 'ok\n');
  assert.equal(r.stderr, '');
});

test('the recap names the step, the cause and what is already live', () => {
  const r = sh(`dr_live "back on h1"
dr_step "front build"
fake() { printf 'noise\\n[UNLOADABLE_DEPENDENCY] Could not load src/x\\nmore noise\\n'; return 7; }
dr_run fake || exit $?`);
  assert.equal(r.status, 7);
  assert.match(r.stderr, /DEPLOY FAILED \(exit 7\)/);
  assert.match(r.stderr, /Failed step : front build/);
  assert.match(r.stderr, /Could not load src\/x/);
  assert.doesNotMatch(r.stderr, /more noise/);
  assert.match(r.stderr, /ALREADY LIVE[\s\S]*back on h1/);
});

test('a memory guard refusal says to wait, with the process lines cut short', () => {
  const r = sh(`dr_step hook
fake() { echo 'GUARD REFUSED: another heavy process is running (one at a time):'; printf '123 cargo %0300d\\n' 0; return 1; }
dr_run fake || exit 1`);
  assert.match(r.stderr, /another heavy build is running/);
  assert.match(r.stderr, /nothing was switched/);
  assert.ok(r.stderr.split('\n').every((l) => l.length <= 160));
});

test('an unrecognised failure shows the last lines; exit 3 says the previous version is back', () => {
  const r = sh(`fake() { echo 'something odd'; return 3; }
dr_run fake || exit $?`);
  assert.match(r.stderr, /something odd/);
  assert.match(r.stderr, /previous version was restored/);
});
