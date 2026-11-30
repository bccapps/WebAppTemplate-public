#!/usr/bin/env node
/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

/**
 * `postbuild` of the back (template `package.base.json`): copies every VENDORED release of the linked shared modules into `dist/`.
 *
 * A vendored release is a folder holding a `SHA256SUMS` under a module's `core/` (`modules_shared/<module>/core/`, or deeper:
 * `llm-client/core/vendor/`): compiled JavaScript, WASM and `.d.ts` that `tsc` neither compiles nor emits (the template tsconfigs
 * exclude `modules_shared/<module>/core/**` + `/*.js`, a `.js` without source has nothing to emit). They are copied as they are, symbolic
 * links to files dereferenced (a link to a directory, which could loop, is left out), to `dist/modules_shared/<module>/…`.
 * A `core/` without `SHA256SUMS` (sources the module owns, compiled by `tsc`)
 * is not copied; an app without any such folder is untouched (nothing copied, exit 0).
 *
 *   node .libs/apptemplate/scripts/copy-vendored-cores.mjs [<stack dir>]      (default: the current directory)
 */

import { cpSync, existsSync, lstatSync, readdirSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MARKER = 'SHA256SUMS';

/**
 * Folders under `dir` that hold a `SHA256SUMS` (the search stops at the first one on each branch). A symbolic link to a directory is
 * never followed (`lstat`: a link cycle inside a `core/` would otherwise recurse until the stack overflows and the build fails).
 */
function vendoredFolders(dir) {
  if (existsSync(path.join(dir, MARKER))) return [dir];
  return readdirSync(dir)
    .map((name) => path.join(dir, name))
    .filter((child) => lstatSync(child).isDirectory())
    .flatMap(vendoredFolders);
}

/** `cpSync` filter: inside a vendored folder a link to a directory (or a broken link) is left out; a link to a file is dereferenced. */
function copyable(root) {
  return (src) => {
    if (src === root || !lstatSync(src).isSymbolicLink()) return true;
    try {
      return !statSync(src).isDirectory();
    } catch {
      return false;
    }
  };
}

/** `{ from, to }` of every vendored folder of `<stackDir>/src/modules_shared/*` (sorted, `to` relative to `dist/modules_shared`). */
export function vendoredCores(stackDir) {
  const shared = path.join(stackDir, 'src', 'modules_shared');
  if (!existsSync(shared)) return [];
  return readdirSync(shared)
    .sort()
    .flatMap((module) => {
      const core = path.join(shared, module, 'core');
      return existsSync(core) && statSync(core).isDirectory()
        ? vendoredFolders(core).map((from) => ({ from, to: path.join(module, path.relative(path.join(shared, module), from)) }))
        : [];
    });
}

/** Copies them into `<stackDir>/dist/modules_shared`; returns what was copied. */
export function copyVendoredCores(stackDir) {
  const found = vendoredCores(stackDir);
  for (const { from, to } of found) cpSync(from, path.join(stackDir, 'dist', 'modules_shared', to), { recursive: true, dereference: true, filter: copyable(from) });
  return found;
}

// Compare REAL paths: apps call this through `.libs/apptemplate` (a symlink), so `process.argv[1]` and `import.meta.url` differ
// textually; without realpath the script exited 0 having copied nothing and `dist` shipped without its vendored cores.
if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(path.resolve(process.argv[1]))) {
  const copied = copyVendoredCores(path.resolve(process.argv[2] ?? process.cwd()));
  for (const { to } of copied) console.log(`vendored core copied: dist/modules_shared/${to}`);
}
