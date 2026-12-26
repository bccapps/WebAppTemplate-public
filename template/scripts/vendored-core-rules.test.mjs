/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The generic rules for vendored releases (DC-12): any `modules_shared/<module>/core/` holding a SHA256SUMS is excluded from tsc, not
// transformed by Jest, skipped by theme:check and copied by the `postbuild`; no rule names a module.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { audit, isVendoredFolder } from './check-theme-colors.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BACK = path.resolve(HERE, '..', 'back');
const json = (file) => JSON.parse(readFileSync(path.join(BACK, file), 'utf8').replace(/^\s*\/\/.*$/gm, ''));

/** The jest configuration the template builds for an app with no shared module and no local overlay. */
async function jestConfig() {
  const file = path.join(BACK, 'jest.config.js');
  const mod = { exports: {} };
  new Function('require', 'module', '__dirname', readFileSync(file, 'utf8'))(createRequire(file), mod, BACK);
  const stack = mkdtempSync(path.join(tmpdir(), 'jest-rules-'));
  mkdirSync(path.join(stack, 'src'), { recursive: true });
  const before = process.cwd();
  process.chdir(stack);
  try { return await mod.exports(); } finally { process.chdir(before); }
}

test('jest: ts-jest only transpiles (a type check in each worker restarts it after every file), with no deprecated option', async () => {
  const [transformer, options] = (await jestConfig()).transform['^.+\\.(t|j)s$'];
  assert.equal(transformer, 'ts-jest');
  assert.equal(options.tsconfig.isolatedModules, true);
  assert.equal(options.isolatedModules, undefined);
});

test('jest: the .js of a vendored release is not transformed, at its real path and at its linked path, whatever the module', async () => {
  const ignored = (await jestConfig()).transformIgnorePatterns.map((pattern) => new RegExp(pattern));
  const skipped = (file) => ignored.some((re) => re.test(file));
  for (const file of [
    '/app/back/.libs/vx-public/nest/conversation/core/facade/cjs/index.js',
    '/app/back/.libs/vx-private/nest/llm-client/core/vendor/index.js',
    '/app/back/.libs/vx-private/nest/voice-live/core/vx_voice_core.js',
    '/app/front/.libs/vx-public/react/conversation/core/facade/esm/index.js',
    '/app/back/src/modules_shared/some-module/core/kits/nest/index.js',
    '/app/back/node_modules/pkg/index.js',
  ]) assert.ok(skipped(file), file);
  for (const file of [
    '/app/back/.libs/vx-public/nest/conversation/host/loadConversationCore.ts',
    '/app/back/.libs/vx-private/nest/llm-client/core/LlmCoreRuntime.ts',
    '/app/back/src/modules/agenthub/core/helper.js',
    '/app/back/.libs/vx-public/nest/conversation/scripts/vendor-core.mjs',
    '/app/back/.libs/vx-public/nest/common/utils/helper.js',
  ]) assert.ok(!skipped(file), file);
});

test('tsconfig: the three back configs exclude the same generic glob and none names a module', () => {
  for (const file of ['tsconfig.json', 'tsconfig.build.json', 'tsconfig.spec.json']) {
    const exclude = json(file).exclude;
    assert.ok(exclude.includes('**/modules_shared/*/core/**/*.js'), file);
    assert.ok(!exclude.some((glob) => /llm-client|voice-live|conversation/.test(glob)), file);
  }
});

test('postbuild: the base package runs the copy script, which exists', () => {
  const postbuild = json('package.base.json').scripts.postbuild;
  assert.equal(postbuild, 'node .libs/apptemplate/scripts/copy-vendored-cores.mjs');
  assert.ok(readFileSync(path.join(HERE, 'copy-vendored-cores.mjs'), 'utf8').length > 0);
});

test('dev start: nest-cli.json copies the vendored releases before launching node (nest start never runs postbuild and wipes dist)', () => {
  const { exec, compilerOptions } = json('nest-cli.json');
  assert.equal(exec, 'node .libs/apptemplate/scripts/copy-vendored-cores.mjs && node');
  assert.equal(compilerOptions.deleteOutDir, true);
});

/** A project tree: files by relative path. */
function project(files) {
  const root = mkdtempSync(path.join(tmpdir(), 'theme-vendored-'));
  for (const [file, text] of Object.entries(files)) { mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); writeFileSync(path.join(root, file), text); }
  return root;
}
const RED = 'a { color: #abcdef; }\n';

test('theme:check skips a vendored release (SHA256SUMS under <module>/core/ of a modules_shared or .libs path), prints it, and still reports the module\'s own files', () => {
  const root = project({
    'front/src/components/Own.css': 'a { color: #123456; }\n',
    'front/.libs/vx-public/react/conversation/core/SHA256SUMS': 'x\n',
    'front/.libs/vx-public/react/conversation/core/kits/react/styles/kit.css': RED,
    'front/.libs/vx-public/react/conversation/styles/own.css': RED,
    'front/src/modules_shared/other/core/SHA256SUMS': 'x\n',
    'front/src/modules_shared/other/core/kit.css': RED,
  });
  const result = audit(root, { extraSourceDirs: ['front/.libs/vx-public/react/conversation', 'front/src/modules_shared/other'] });
  assert.deepEqual(Object.keys(result.files).sort(), ['front/.libs/vx-public/react/conversation/styles/own.css', 'front/src/components/Own.css']);
  assert.deepEqual(result.skipped.sort(), ['front/.libs/vx-public/react/conversation/core', 'front/src/modules_shared/other/core']);
});

test('theme:check prints each skipped vendored folder (text and --json)', () => {
  const root = project({
    '.themecolorsrc.json': JSON.stringify({ extraSourceDirs: ['front/.libs/vx-public/react/conversation'] }),
    'front/src/App.css': 'a { color: var(--x); }\n',
    'front/.libs/vx-public/react/conversation/core/SHA256SUMS': 'x\n',
    'front/.libs/vx-public/react/conversation/core/kit.css': RED,
  });
  const text = spawnSync(process.execPath, [path.join(HERE, 'check-theme-colors.mjs'), '--root', root], { encoding: 'utf8' });
  assert.equal(text.status, 0);
  assert.match(text.stdout, /skipped vendored release: front\/\.libs\/vx-public\/react\/conversation\/core/);
  const json = JSON.parse(spawnSync(process.execPath, [path.join(HERE, 'check-theme-colors.mjs'), '--root', root, '--json'], { encoding: 'utf8' }).stdout);
  assert.deepEqual(json.skipped, ['front/.libs/vx-public/react/conversation/core']);
  assert.equal(json.total, 0);
});

test('theme:check ignores a SHA256SUMS anywhere else: in front/src, in a core/ outside modules_shared and .libs, in a .libs folder that is not a <module>/core/', () => {
  const root = project({
    'front/src/vendored/core/SHA256SUMS': 'x\n',
    'front/src/vendored/core/kits/kit.css': RED,
    'front/src/core/SHA256SUMS': 'x\n',
    'front/src/core/hidden.css': RED,
    'front/src/components/SHA256SUMS': 'x\n',
    'front/src/components/Plain.css': RED,
    'front/.libs/vx-public/react/conversation/styles/SHA256SUMS': 'x\n',
    'front/.libs/vx-public/react/conversation/styles/own.css': RED,
    'front/.libs/vx-public/react/SHA256SUMS': 'x\n',
    'front/.libs/vx-public/react/loose.css': RED,
  });
  const result = audit(root, { extraSourceDirs: ['front/.libs/vx-public/react'] });
  assert.deepEqual(Object.keys(result.files).sort(), [
    'front/.libs/vx-public/react/conversation/styles/own.css',
    'front/.libs/vx-public/react/loose.css',
    'front/src/components/Plain.css',
    'front/src/core/hidden.css',
    'front/src/vendored/core/kits/kit.css',
  ]);
  assert.deepEqual(result.skipped, []);
});

test('isVendoredFolder: the path must say <module>/core/ below modules_shared or .libs, and the marker must be there', () => {
  for (const rel of ['front/.libs/vx-public/react/conversation/core', 'back/src/modules_shared/x/core', 'front/src/modules_shared/x/core/vendor', 'front/.libs/vx-private/react/x/core/vendor/y']) assert.equal(isVendoredFolder(rel, true), true, rel);
  for (const rel of ['front/src/core', 'front/src/vendored/core', 'front/.libs/core', 'front/.libs/vx-public/core', 'front/src/modules_shared/core', 'front/src/components', 'front/src/modules_shared/x/coreish']) assert.equal(isVendoredFolder(rel, true), false, rel);
  assert.equal(isVendoredFolder('front/.libs/vx-public/react/conversation/core', false), false);
});
