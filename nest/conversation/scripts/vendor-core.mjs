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
 * Vendors a vx-conversation-core release archive (`dist/vx-conversation-core-<version>-wasm.tgz`, `docs/release.md` of that
 * repository) into `core/`, byte for byte. Generic over the archive: it copies every file the archive carries (the folders
 * of today: `facade/`, `node/`, `web/`, `types/`, `kits/nest/`, `connectors/core/`, `schema/`; a richer archive adds
 * `connectors/<channel>/` and `kits/react/` without a change here).
 *
 *   node scripts/vendor-core.mjs --from <archive.tgz> [--dest <dir>] [--all | --only <prefix,...> | --skip <prefix,...>]
 *   node scripts/vendor-core.mjs --check [--dest <dir>]
 *
 * `--dest` defaults to `core/` next to `scripts/`. With neither `--only` nor `--skip` the back copy skips what only a browser reads
 * (`BACK_SKIP`: `web/`, the ESM builds, the React kit and its messages); `--all` copies the whole archive. `--only` / `--skip` take path prefixes (`kits/nest`, `web`; a star stands for one path
 * segment: `connectors/<star>/esm`): `VERSION` and `MANIFEST.json` are always kept. Vendoring:
 *   1. the sha256 of the archive must match the `SHA256SUMS` next to it (a line ending with the archive's name);
 *   2. the unpacked archive must match its own `MANIFEST.json` (format 2 only; no file modified, missing or added;
 *      `coreApi` and `schemaVersion` equal to `types/index.d.ts`), like `core/release/manifest.mjs verify` upstream;
 *   3. the selected files are copied without any transformation; `SHA256SUMS` of the copy is written (`<sha256>  <path>`).
 * `--check` (CI) verifies the copy: every file matches `SHA256SUMS`, every file is the one the manifest lists, and the files of a
 * directory travel together (a directory present holds every manifest file of that directory; a whole directory removed together with
 * its `SHA256SUMS` lines reads as a selection, like `--skip`, not as damage). Exit 1 on any difference.
 */

import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SUMS = 'SHA256SUMS';
const MANIFEST = 'MANIFEST.json';
const FORMAT = 2;
const ALWAYS = ['VERSION', MANIFEST];
const here = dirname(fileURLToPath(import.meta.url));
const DEFAULT_DEST = resolve(here, '..', 'core');
/** What the Nest back never loads: the browser WASM, the ESM builds (a star is one path segment), the React kit and its messages. */
export const BACK_SKIP = ['web', 'facade/esm', 'connectors/*/esm', 'kits/react', 'kits/messages'];

const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

/** Every file under `dir` as sorted `/` paths relative to it. */
export function listFiles(dir, base = dir) {
  const found = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) found.push(...listFiles(path, base));
    else found.push(relative(base, path).split(sep).join('/'));
  }
  return found.sort();
}

function contractConstant(dir, name) {
  const text = readFileSync(join(dir, 'types', 'index.d.ts'), 'utf8');
  const match = new RegExp(`export declare const ${name} = ([^;]+);`).exec(text);
  if (match === null) throw new Error(`${name} not found in types/index.d.ts`);
  return JSON.parse(match[1].replace(/^'(.*)'$/, '"$1"'));
}

function readManifest(dir) {
  const manifest = JSON.parse(readFileSync(join(dir, MANIFEST), 'utf8'));
  if (manifest.format !== FORMAT) throw new Error(`${MANIFEST}: unknown manifest format ${manifest.format} (only ${FORMAT} is read)`);
  if (!Array.isArray(manifest.files)) throw new Error(`${MANIFEST}: no files list`);
  return manifest;
}

/** Problems between a complete unpacked archive and its manifest (empty = consistent). */
export function verifyArchive(dir) {
  const manifest = readManifest(dir);
  const problems = [];
  const onDisk = new Set(listFiles(dir).filter((file) => file !== MANIFEST));
  const listed = new Set();
  for (const { sha256: expected, path } of manifest.files) {
    listed.add(path);
    if (!onDisk.has(path)) problems.push(`missing: ${path}`);
    else if (sha256(join(dir, path)) !== expected) problems.push(`modified: ${path}`);
  }
  for (const file of onDisk) if (!listed.has(file)) problems.push(`not in the manifest: ${file}`);
  if (onDisk.has('types/index.d.ts')) {
    if (manifest.coreApi !== contractConstant(dir, 'CORE_API')) problems.push('coreApi differs from types/index.d.ts');
    if (manifest.schemaVersion !== contractConstant(dir, 'SCHEMA_VERSION')) problems.push('schemaVersion differs from types/index.d.ts');
  }
  return problems;
}

const sumsText = (dir) => `${listFiles(dir).filter((file) => file !== SUMS).map((file) => `${sha256(join(dir, file))}  ${file}`).join('\n')}\n`;

function parseSums(text) {
  const entries = new Map();
  for (const line of text.split('\n')) {
    if (line === '') continue;
    const match = /^([0-9a-f]{64}) {2}(.+)$/.exec(line);
    if (match === null) throw new Error(`${SUMS}: malformed line`);
    entries.set(match[2], match[1]);
  }
  return entries;
}

/** Problems of a vendored copy (empty = consistent). */
export function checkVendored(dest) {
  if (!existsSync(join(dest, SUMS)) || !existsSync(join(dest, MANIFEST)) || !existsSync(join(dest, 'VERSION'))) {
    return [`${dest}: ${SUMS}, ${MANIFEST} or VERSION missing`];
  }
  const problems = [];
  let manifest;
  try { manifest = readManifest(dest); } catch (error) { return [error.message]; }
  const recorded = parseSums(readFileSync(join(dest, SUMS), 'utf8'));
  const present = listFiles(dest).filter((file) => file !== SUMS);
  for (const file of present) {
    if (!recorded.has(file)) problems.push(`not in ${SUMS}: ${file}`);
    else if (recorded.get(file) !== sha256(join(dest, file))) problems.push(`modified: ${file}`);
  }
  for (const file of recorded.keys()) if (!present.includes(file)) problems.push(`missing: ${file}`);
  const listed = new Map(manifest.files.map((entry) => [entry.path, entry.sha256]));
  for (const file of present.filter((name) => name !== MANIFEST)) {
    if (!listed.has(file)) problems.push(`not in the manifest: ${file}`);
    else if (listed.get(file) !== sha256(join(dest, file))) problems.push(`differs from the manifest: ${file}`);
  }
  // Root-level files (VERSION, package.json…) are selected one by one; below the root a directory is kept whole.
  const folders = new Set(present.map((file) => dirname(file)).filter((folder) => folder !== '.'));
  for (const path of listed.keys()) if (folders.has(dirname(path)) && !present.includes(path)) problems.push(`missing from a directory kept: ${path}`);
  return problems;
}

// `prefix` is a path prefix; a star stands for one path segment (`connectors/<star>/esm`).
const escapeRegex = (text) => text.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
const under = (file, prefix) => new RegExp(`^${prefix.split('*').map(escapeRegex).join('[^/]+')}(/|$)`).test(file);

const keep = (file, only, skip) => ALWAYS.includes(file)
  || ((only.length === 0 || only.some((prefix) => under(file, prefix))) && !skip.some((prefix) => under(file, prefix)));

function checkArchiveSum(archive) {
  const sumsFile = join(dirname(archive), SUMS);
  if (!existsSync(sumsFile)) throw new Error(`no ${SUMS} next to the archive`);
  const line = readFileSync(sumsFile, 'utf8').split('\n').find((entry) => entry.trim().endsWith(` ${basename(archive)}`));
  const got = sha256(archive);
  if (line === undefined || line.split(/\s+/)[0] !== got) throw new Error(`sha256 mismatch for ${basename(archive)} (got ${got})`);
}

/** Vendors `archive` into `dest`; returns the stamp (`VERSION`) and the number of files written. */
export function vendor({ archive, dest = DEFAULT_DEST, only = [], skip = [] }) {
  const tgz = resolve(archive);
  checkArchiveSum(tgz);
  const tmp = mkdtempSync(join(tmpdir(), 'vx-conversation-core-'));
  try {
    execFileSync('tar', ['xzf', tgz, '-C', tmp]);
    const pkg = join(tmp, 'package');
    if (!existsSync(join(pkg, MANIFEST))) throw new Error(`the archive has no package/${MANIFEST}`);
    const problems = verifyArchive(pkg);
    if (problems.length > 0) throw new Error(`the archive does not match its manifest:\n  ${problems.join('\n  ')}`);
    const files = listFiles(pkg).filter((file) => keep(file, only, skip));
    rmSync(dest, { recursive: true, force: true });
    for (const file of files) {
      mkdirSync(dirname(join(dest, file)), { recursive: true });
      copyFileSync(join(pkg, file), join(dest, file));
    }
    writeFileSync(join(dest, SUMS), sumsText(dest));
    const leftover = checkVendored(dest);
    if (leftover.length > 0) throw new Error(`the copy is inconsistent:\n  ${leftover.join('\n  ')}`);
    return { stamp: readFileSync(join(dest, 'VERSION'), 'utf8').trim(), files: files.length };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

function option(args, name) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

const list = (value) => (value === undefined ? [] : value.split(',').map((item) => item.trim().replace(/\/+$/, '')).filter(Boolean));

export function main(args) {
  const dest = resolve(option(args, '--dest') ?? DEFAULT_DEST);
  if (args.includes('--check')) {
    const problems = checkVendored(dest);
    if (problems.length > 0) {
      console.error(`${dest} is not a faithful copy:\n  ${problems.join('\n  ')}`);
      return 1;
    }
    console.log(`${dest}: vendored core consistent, ${readFileSync(join(dest, 'VERSION'), 'utf8').trim()}`);
    return 0;
  }
  const archive = option(args, '--from');
  if (archive === undefined) {
    console.error('usage: vendor-core.mjs --from <archive.tgz> [--dest <dir>] [--all | --only <prefix,...> | --skip <prefix,...>] | --check [--dest <dir>]');
    return 2;
  }
  try {
    const only = list(option(args, '--only'));
    const skip = list(option(args, '--skip'));
    const selection = args.includes('--all') ? { only: [], skip: [] } : { only, skip: only.length === 0 && skip.length === 0 ? BACK_SKIP : skip };
    const { stamp, files } = vendor({ archive, dest, ...selection });
    console.log(`vendored core ${stamp}: ${files} files into ${dest}`);
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exit(main(process.argv.slice(2)));
