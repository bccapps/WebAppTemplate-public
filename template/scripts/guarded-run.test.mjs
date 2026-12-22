/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// guarded_run.sh is one file shared with projects that have no Node tests: its tests are test_guarded_run.py, next to it, shared too.
// This file only runs them with the template's own. Offline, no heavy command. Run: node --test scripts/guarded-run.test.mjs   (needs bash and python3)

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPTS = path.dirname(fileURLToPath(import.meta.url));

test('guarded_run.sh: memory budget, exclusive commands, shared build folder, monitoring failures', () => {
  const run = spawnSync('python3', ['-m', 'unittest', 'test_guarded_run'], {
    cwd: SCRIPTS,
    encoding: 'utf8',
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
  });
  assert.equal(run.status, 0, run.stderr || String(run.error));
  assert.match(run.stderr, /Ran [1-9]\d* tests/);
});
