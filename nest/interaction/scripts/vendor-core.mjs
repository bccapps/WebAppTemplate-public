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
 * Vendors the shared conversation core (vx-conversation-core release archive, `dist/vx-conversation-core-<version>-wasm.tgz`,
 * docs/release.md of that repository) into `nest/interaction/core/`. It verifies and copies; it never transforms a byte.
 *
 *   node scripts/vendor-core.mjs --from <archive.tgz> [--core-dir <dir>]   vendor
 *   node scripts/vendor-core.mjs --check [--core-dir <dir>]                verify the vendored copy (CI)
 *
 * Vendoring checks, in this order: the archive's sha256 against the `SHA256SUMS` next to it; every file of the unpacked
 * `package/` against its `MANIFEST.json` (format 2: `files` is an array of `{ sha256, path }`; format 1 is refused; no file changed, missing or added; `VERSION` equals the manifest stamp; `coreApi` and
 * `schemaVersion` equal the constants of `types/index.d.ts`). Only the folders a CommonJS Nest back needs are copied:
 * `facade/cjs`, `node` (the WASM, wasm-bindgen `--target nodejs`), `types`, `kits/nest` (the compiled server kit), plus
 * `VERSION` and `MANIFEST.json`. `core/SHA256SUMS` lists the copy (it also marks the folder as a vendored release: the entity
 * globs of `database` and the licence-header tool do not read it).
 *
 * `--check` verifies that the copy still matches its `SHA256SUMS`, that every file is the one the archive's manifest lists (same
 * sha256), that nothing foreign was added, and that `VERSION`, `coreApi` and `schemaVersion` agree.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : null;
};
const coreDir = path.resolve(flag('--core-dir') ?? path.join(here, '..', 'core'));

/** What a CommonJS Nest back uses of the archive (folders and single files, relative to `package/`). */
const VENDORED = ['facade/cjs', 'node', 'types', 'kits/nest', 'VERSION', 'MANIFEST.json'];
/** Files the copy must hold for the module to load the core. */
const REQUIRED = ['facade/cjs/index.js', 'facade/cjs/node.js', 'node/vx_conversation_core.js', 'node/vx_conversation_core_bg.wasm', 'types/index.d.ts', 'kits/nest/index.js', 'kits/nest/core/schema.js'];

/** A refusal: thrown so that the temporary folder of `vendor` is always removed, reported once at the end. */
class VendorRefusal extends Error {}

function fail(message) {
  throw new VendorRefusal(message);
}

const sha = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const walk = (dir, base = dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(path.join(dir, entry.name), base) : [path.relative(base, path.join(dir, entry.name)).split(path.sep).join('/')])).sort();

/** `SHA256SUMS` text of a folder (every file but the list itself). */
function sums(dir) {
  return walk(dir).filter((file) => file !== 'SHA256SUMS').map((file) => `${sha(path.join(dir, file))}  ${file}`).join('\n') + '\n';
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    return fail(`${file} is unreadable (${error instanceof Error ? error.message : error})`);
  }
}

/** The manifest's files as a path to sha256 map. Format 2 only (an array of `{ sha256, path }`): anything else is refused. */
function manifestFiles(manifest) {
  if (manifest.format !== 2) fail(`unsupported manifest format ${manifest.format} (this script reads format 2; rebuild the archive)`);
  if (!Array.isArray(manifest.files)) fail('the manifest has no files array');
  const files = new Map();
  for (const entry of manifest.files) {
    if (typeof entry?.path !== 'string' || !/^[0-9a-f]{64}$/.test(entry?.sha256 ?? '')) fail(`malformed manifest entry ${JSON.stringify(entry)}`);
    if (files.has(entry.path)) fail(`the manifest lists ${entry.path} twice`);
    files.set(entry.path, entry.sha256);
  }
  return files;
}

/** `coreApi` and `schemaVersion` as `types/index.d.ts` declares them (the manifest must agree). */
function declaredVersions(root) {
  const text = fs.readFileSync(path.join(root, 'types', 'index.d.ts'), 'utf8');
  const coreApi = /export declare const CORE_API = (\d+);/.exec(text)?.[1];
  const schema = /export declare const SCHEMA_VERSION = "([^"]+)";/.exec(text)?.[1];
  if (!coreApi || !schema) fail('types/index.d.ts declares no CORE_API / SCHEMA_VERSION');
  return { coreApi: Number(coreApi), schemaVersion: schema };
}

/** The version fields shared by both checks: stamp, `coreApi`, `schemaVersion`. */
function checkVersions(root, manifest) {
  const stamp = fs.readFileSync(path.join(root, 'VERSION'), 'utf8').trim();
  if (stamp !== manifest.stamp) fail(`VERSION says ${stamp}, the manifest says ${manifest.stamp}`);
  const declared = declaredVersions(root);
  if (declared.coreApi !== manifest.coreApi) fail(`types/index.d.ts has CORE_API ${declared.coreApi}, the manifest ${manifest.coreApi}`);
  if (declared.schemaVersion !== manifest.schemaVersion) fail(`types/index.d.ts has SCHEMA_VERSION ${declared.schemaVersion}, the manifest ${manifest.schemaVersion}`);
  return stamp;
}

/** The unpacked archive is exactly what its manifest says (nothing changed, missing or added). */
function verifyPackage(pkg) {
  const manifest = readJson(path.join(pkg, 'MANIFEST.json'));
  const listed = manifestFiles(manifest);
  for (const [file, expected] of listed) {
    const full = path.join(pkg, file);
    if (!fs.existsSync(full)) fail(`the archive lacks ${file}, which its manifest lists`);
    if (sha(full) !== expected) fail(`${file} does not match the manifest of the archive`);
  }
  const extra = walk(pkg).filter((file) => file !== 'MANIFEST.json' && !listed.has(file));
  if (extra.length > 0) fail(`the archive holds files its manifest does not list: ${extra.slice(0, 5).join(', ')}`);
  return { manifest, stamp: checkVersions(pkg, manifest) };
}

/** Archive sha256 against the `SHA256SUMS` next to it, then unpack into a fresh temporary folder. */
function unpack(archive) {
  const sumsFile = path.join(path.dirname(archive), 'SHA256SUMS');
  if (!fs.existsSync(sumsFile)) fail('no SHA256SUMS next to the archive');
  const line = fs.readFileSync(sumsFile, 'utf8').split('\n').find((candidate) => candidate.trim().endsWith(path.basename(archive)));
  const got = sha(archive);
  if (!line || line.trim().split(/\s+/)[0] !== got) fail(`sha256 mismatch for ${path.basename(archive)} (got ${got})`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vx-conversation-core-'));
  execFileSync('tar', ['xzf', archive, '-C', tmp]);
  return { tmp, pkg: path.join(tmp, 'package') };
}

function copyVendored(pkg, dest) {
  fs.rmSync(dest, { recursive: true, force: true });
  const files = walk(pkg).filter((file) => VENDORED.some((entry) => file === entry || file.startsWith(`${entry}/`)));
  for (const file of files) {
    const to = path.join(dest, file);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(pkg, file), to);
  }
  fs.writeFileSync(path.join(dest, 'SHA256SUMS'), sums(dest));
  return files.length;
}

function vendor(archive) {
  const { tmp, pkg } = unpack(path.resolve(archive));
  try {
    const { stamp } = verifyPackage(pkg);
    const count = copyVendored(pkg, coreDir);
    console.log(`vendored core ${stamp}: ${count} files into ${coreDir}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function check() {
  if (!fs.existsSync(path.join(coreDir, 'SHA256SUMS'))) fail(`${coreDir}: SHA256SUMS missing (run with --from <archive>)`);
  if (fs.readFileSync(path.join(coreDir, 'SHA256SUMS'), 'utf8') !== sums(coreDir)) fail(`${coreDir}: files do not match SHA256SUMS`);
  for (const file of REQUIRED) if (!fs.existsSync(path.join(coreDir, file))) fail(`${coreDir}: ${file} missing`);
  const manifest = readJson(path.join(coreDir, 'MANIFEST.json'));
  const listed = manifestFiles(manifest);
  for (const file of walk(coreDir).filter((entry) => entry !== 'SHA256SUMS' && entry !== 'MANIFEST.json')) {
    if (!listed.has(file)) fail(`${file} is not a file of the archive (the manifest does not list it)`);
    if (sha(path.join(coreDir, file)) !== listed.get(file)) fail(`${file} differs from the archive (manifest sha256)`);
  }
  console.log(`vendored core consistent, ${checkVersions(coreDir, manifest)} (coreApi ${manifest.coreApi}, schema ${manifest.schemaVersion})`);
}

try {
  if (args.includes('--check')) check();
  else if (flag('--from')) vendor(flag('--from'));
  else {
    console.error('usage: vendor-core.mjs --from <vx-conversation-core-<version>-wasm.tgz> | --check   [--core-dir <dir>]');
    process.exit(2);
  }
} catch (error) {
  if (!(error instanceof VendorRefusal)) throw error;
  console.error(`vendor-core: ${error.message}`);
  process.exit(1);
}
