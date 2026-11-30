/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// copy-vendored-cores.mjs (postbuild of the back): a `core/` that carries a SHA256SUMS is copied into dist, any other folder is not.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { copyVendoredCores, vendoredCores } from './copy-vendored-cores.mjs';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'copy-vendored-cores.mjs');

const put = (file, content) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
};

/** A stack whose modules_shared holds symlinks into a libraries folder, like a real app. */
function stack() {
  const root = mkdtempSync(path.join(tmpdir(), 'copy-cores-'));
  const libs = path.join(root, '.libs', 'vx', 'nest');
  const shared = path.join(root, 'back', 'src', 'modules_shared');
  mkdirSync(shared, { recursive: true });
  const link = (name) => symlinkSync(path.join(libs, name), path.join(shared, name));
  // conversation: core/ itself is the vendored release (SHA256SUMS at its root), with a binary and a nested file
  put(path.join(libs, 'conversation', 'core', 'SHA256SUMS'), 'x\n');
  put(path.join(libs, 'conversation', 'core', 'kits', 'nest', 'index.js'), 'exports.kit = 1;\n');
  writeFileSync(path.join(libs, 'conversation', 'core', 'node.wasm'), Buffer.from([0, 97, 115, 109, 255]));
  put(path.join(libs, 'conversation', 'Module.ts'), 'export {};\n');
  // llm-client: own sources in core/, the vendored release one level down
  put(path.join(libs, 'llm-client', 'core', 'Runtime.ts'), 'export {};\n');
  put(path.join(libs, 'llm-client', 'core', 'vendor', 'SHA256SUMS'), 'x\n');
  put(path.join(libs, 'llm-client', 'core', 'vendor', 'glue.js'), 'export const g = 1;\n');
  // own: a core/ the module owns (no SHA256SUMS): tsc compiles it, nothing to copy
  put(path.join(libs, 'own', 'core', 'Own.js'), 'x\n');
  // plain: no core/ at all
  put(path.join(libs, 'plain', 'Plain.ts'), 'export {};\n');
  for (const name of ['conversation', 'llm-client', 'own', 'plain']) link(name);
  return { root, back: path.join(root, 'back') };
}

test('finds the folders that hold a SHA256SUMS under a module core/, at any depth, and nothing else', () => {
  const { root, back } = stack();
  assert.deepEqual(vendoredCores(back).map(({ to }) => to), ['conversation/core', 'llm-client/core/vendor']);
  rmSync(root, { recursive: true });
});

test('copies them into dist/modules_shared, symbolic links dereferenced, binaries intact, other folders left out', () => {
  const { root, back } = stack();
  copyVendoredCores(back);
  const dist = path.join(back, 'dist', 'modules_shared');
  assert.equal(readFileSync(path.join(dist, 'conversation', 'core', 'kits', 'nest', 'index.js'), 'utf8'), 'exports.kit = 1;\n');
  assert.deepEqual(readFileSync(path.join(dist, 'conversation', 'core', 'node.wasm')), Buffer.from([0, 97, 115, 109, 255]));
  assert.equal(readFileSync(path.join(dist, 'llm-client', 'core', 'vendor', 'glue.js'), 'utf8'), 'export const g = 1;\n');
  assert.ok(!existsSync(path.join(dist, 'llm-client', 'core', 'Runtime.ts')), 'the own sources of core/ are tsc\'s');
  assert.ok(!existsSync(path.join(dist, 'own')), 'a core/ without SHA256SUMS is not copied');
  assert.ok(!existsSync(path.join(dist, 'plain')) && !existsSync(path.join(dist, 'conversation', 'Module.ts')));
  rmSync(root, { recursive: true });
});

test('an app without modules_shared, or without any vendored core, is untouched (nothing created, exit 0)', () => {
  const bare = mkdtempSync(path.join(tmpdir(), 'copy-cores-bare-'));
  mkdirSync(path.join(bare, 'src'), { recursive: true });
  assert.deepEqual(copyVendoredCores(bare), []);
  assert.ok(!existsSync(path.join(bare, 'dist')));
  mkdirSync(path.join(bare, 'src', 'modules_shared', 'common'), { recursive: true });
  put(path.join(bare, 'src', 'modules_shared', 'common', 'core', 'x.ts'), 'export {};\n');
  const run = spawnSync(process.execPath, [SCRIPT, bare], { encoding: 'utf8' });
  assert.equal(run.status, 0);
  assert.equal(run.stdout, '');
  assert.ok(!existsSync(path.join(bare, 'dist')));
  rmSync(bare, { recursive: true });
});

test('the command line copies and reports each folder; a rerun overwrites in place', () => {
  const { root, back } = stack();
  const run = () => spawnSync(process.execPath, [SCRIPT, back], { encoding: 'utf8' });
  assert.match(run().stdout, /dist\/modules_shared\/conversation\/core\n.*dist\/modules_shared\/llm-client\/core\/vendor/s);
  writeFileSync(path.join(back, 'src', 'modules_shared', 'conversation', 'core', 'kits', 'nest', 'index.js'), 'exports.kit = 2;\n');
  assert.equal(run().status, 0);
  assert.equal(readFileSync(path.join(back, 'dist', 'modules_shared', 'conversation', 'core', 'kits', 'nest', 'index.js'), 'utf8'), 'exports.kit = 2;\n');
  rmSync(root, { recursive: true });
});

test('a symbolic-link cycle inside a core/ cannot crash the search nor the copy; a link to a file is still dereferenced', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'copy-cores-cycle-'));
  const shared = path.join(root, 'back', 'src', 'modules_shared');
  // searched: a core/ with no SHA256SUMS at its root and a link back to its own parent (endless descent without lstat)
  const searched = path.join(shared, 'loopy', 'core');
  put(path.join(searched, 'vendor', 'SHA256SUMS'), 'x\n');
  put(path.join(searched, 'vendor', 'glue.js'), 'export const g = 1;\n');
  symlinkSync(searched, path.join(searched, 'again'));
  symlinkSync(path.join(searched, '..'), path.join(searched, 'up'));
  // copied: a vendored folder holding a link to a directory that contains it (a cycle), a link to a file and a broken link
  const vendored = path.join(shared, 'looped', 'core');
  put(path.join(vendored, 'SHA256SUMS'), 'x\n');
  put(path.join(vendored, 'real.js'), 'exports.r = 1;\n');
  symlinkSync(vendored, path.join(vendored, 'cycle'));
  symlinkSync(path.join(vendored, 'real.js'), path.join(vendored, 'alias.js'));
  symlinkSync(path.join(vendored, 'missing'), path.join(vendored, 'broken'));
  assert.deepEqual(vendoredCores(path.join(root, 'back')).map(({ to }) => to), ['looped/core', 'loopy/core/vendor']);
  copyVendoredCores(path.join(root, 'back'));
  const dist = path.join(root, 'back', 'dist', 'modules_shared');
  assert.equal(readFileSync(path.join(dist, 'looped', 'core', 'real.js'), 'utf8'), 'exports.r = 1;\n');
  assert.equal(readFileSync(path.join(dist, 'looped', 'core', 'alias.js'), 'utf8'), 'exports.r = 1;\n');
  assert.ok(!existsSync(path.join(dist, 'looped', 'core', 'cycle')) && !existsSync(path.join(dist, 'looped', 'core', 'broken')));
  assert.equal(readFileSync(path.join(dist, 'loopy', 'core', 'vendor', 'glue.js'), 'utf8'), 'export const g = 1;\n');
  rmSync(root, { recursive: true });
});

test('run through a symbolic link to the script (apps call .libs/apptemplate/scripts/...), the command line still copies', () => {
  const { root, back } = stack();
  const linked = path.join(root, 'linked-template');
  symlinkSync(path.dirname(SCRIPT), linked);
  const run = spawnSync(process.execPath, [path.join(linked, 'copy-vendored-cores.mjs'), back], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /dist\/modules_shared\/conversation\/core/);
  assert.equal(readFileSync(path.join(back, 'dist', 'modules_shared', 'conversation', 'core', 'kits', 'nest', 'index.js'), 'utf8'), 'exports.kit = 1;\n');
  rmSync(root, { recursive: true });
});
