/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Tests of `run.sh preprod|prod --branch <name> | --git-tag <name>` (argument handling only; the clean-clone deploy itself is
// covered by deploy-from-main.test.mjs). Offline, on the stub binaries of deploy-test-kit.mjs.
//
// Run: node --test scripts/run-git-ref.test.mjs   (needs bash and python3)

import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { makeProject } from './deploy-test-kit.mjs';

/** The kit stubs git (logs and succeeds): these tests need the real one (ref name validation, `not a git working copy`). */
function project() {
  const p = makeProject();
  rmSync(path.join(p.root, '.stubs', 'git'), { force: true });
  return p;
}

const strip = (s) => s.replace(/\x1b\[[0-9;]*m/g, '');

for (const args of [['--branch', 'a', '--git-tag', 'b'], ['--branch=a', '--git-tag=b']]) {
  test(`run.sh prod ${args.join(' ')}: exclusive, refused before anything runs`, () => {
    const p = project();
    try {
      const r = p.run(['prod', ...args]);
      assert.equal(r.status, 1, r.out);
      assert.match(strip(r.out), /--branch and --git-tag are exclusive/);
      assert.equal(p.logLines().length, 0);
    } finally { p.cleanup(); }
  });
}

test('run.sh prod --branch without a name: refused', () => {
  const p = project();
  try {
    const r = p.run(['prod', '--branch']);
    assert.equal(r.status, 1, r.out);
    assert.match(strip(r.out), /--branch needs a name/);
    assert.equal(p.logLines().length, 0);
  } finally { p.cleanup(); }
});

for (const bad of ['bad..name', 'has space', '-x', 'a~b']) {
  test(`run.sh prod --git-tag '${bad}': not a valid git ref name, refused`, () => {
    const p = project();
    try {
      const r = p.run(['prod', '--git-tag', bad]);
      assert.equal(r.status, 1, r.out);
      assert.match(strip(r.out), /is not a valid git tag name/);
      assert.equal(p.logLines().length, 0);
    } finally { p.cleanup(); }
  });
}

test('run.sh prod --branch x --migrate: refused (migrations would come from the working copy)', () => {
  const p = project();
  try {
    const r = p.run(['prod', '--branch', 'x', '--migrate']);
    assert.equal(r.status, 1, r.out);
    assert.match(strip(r.out), /--migrate cannot be combined with --branch/);
    assert.equal(p.logLines().length, 0);
  } finally { p.cleanup(); }
});

for (const [cmd, flag] of [['prod', ['--branch', 'release']], ['preprod', ['--git-tag=v1.0']]]) {
  test(`run.sh ${cmd} ${flag.join(' ')}: skips the library sync and hands the ref to the clean-clone deploy (not forwarded as an argument)`, () => {
    const p = project();
    try {
      // the kit project is not a git repository: the deploy then stops at its clean-clone step, which proves the ref was taken
      const r = p.run([cmd, ...flag, '--target=back']);
      const out = strip(r.out);
      assert.match(out, /Deploying git (branch release|tag v1\.0) from a clean clone/);
      assert.match(out, /Deploying (branch release|tag v1\.0) from a clean temporary clone|not a git working copy/);
      assert.doesNotMatch(out, /Syncing shared libraries/);
      assert.equal(p.logLines().filter((l) => l.startsWith('update_common.sh')).length, 0);
    } finally { p.cleanup(); }
  });
}
