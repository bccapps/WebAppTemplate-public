/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

/**
 * `scripts/vendor-core.mjs`: verifies and copies, never transforms. A synthetic release archive (same layout and manifest as
 * vx-conversation-core's `dist/*-wasm.tgz`) proves the checks; the real vendored copy must pass `--check`.
 */
import { afterEach, describe, expect, it } from '@jest/globals';
import { execFileSync, spawnSync } from 'child_process';
import { createHash } from 'crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';

const script = join(__dirname, 'vendor-core.mjs');
const realCore = join(__dirname, '..', 'core');
const sha = (text: string | Buffer): string => createHash('sha256').update(text).digest('hex');

/** The files of a fake release: vendored folders, plus `web/` and `connectors/` which the script must leave out. */
const RELEASE_FILES: Record<string, string> = {
  'facade/cjs/index.js': 'module.exports = {};\n',
  'facade/cjs/node.js': 'module.exports = {};\n',
  'facade/esm/index.js': 'export {};\n',
  'node/vx_conversation_core.js': 'module.exports = {};\n',
  'node/vx_conversation_core_bg.wasm': 'wasm-bytes',
  'web/index.js': 'export {};\n',
  'types/index.d.ts': 'export declare const CORE_API = 1;\nexport declare const SCHEMA_VERSION = "1.5.0";\n',
  'kits/nest/index.js': 'module.exports = {};\n',
  'kits/nest/core/schema.js': 'module.exports = {};\n',
  'connectors/core/cjs/index.js': 'module.exports = {};\n',
};

interface Fixture {
  dir: string;
  archive: string;
}

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function write(root: string, files: Record<string, string>): void {
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), content);
  }
}

/** Builds `<dir>/package/` (with its manifest) and the `.tgz` + `SHA256SUMS` next to it; `tamper` runs after the manifest. */
function fixture(options: { tamper?: (pkg: string) => void; badArchiveSum?: boolean; stamp?: string; format?: number } = {}): Fixture {
  const dir = mkdtempSync(join(tmpdir(), 'vx-vendor-core-'));
  dirs.push(dir);
  const pkg = join(dir, 'build', 'package');
  write(pkg, { ...RELEASE_FILES, VERSION: '0.1.0+abc123\n' });
  const manifest = {
    name: 'vx-conversation-core', format: options.format ?? 2, version: '0.1.0', stamp: options.stamp ?? '0.1.0+abc123', coreApi: 1, schemaVersion: '1.5.0',
    files: [] as Array<{ sha256: string; path: string }>,
  };
  for (const [file, content] of Object.entries({ ...RELEASE_FILES, VERSION: '0.1.0+abc123\n' }).sort(([a], [b]) => (a < b ? -1 : 1))) manifest.files.push({ sha256: sha(content), path: file });
  write(pkg, { 'MANIFEST.json': JSON.stringify(manifest) });
  options.tamper?.(pkg);
  const archive = join(dir, 'vx-conversation-core-0.1.0-wasm.tgz');
  execFileSync('tar', ['czf', archive, '-C', join(dir, 'build'), 'package']);
  writeFileSync(join(dir, 'SHA256SUMS'), `${options.badArchiveSum ? '0'.repeat(64) : sha(readFileSync(archive))}  vx-conversation-core-0.1.0-wasm.tgz\n`);
  return { dir, archive };
}

const run = (...args: string[]) => spawnSync('node', [script, ...args], { encoding: 'utf8' });

function filesOf(dir: string, base = dir): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? filesOf(join(dir, entry.name), base) : [join(dir, entry.name).slice(base.length + 1)])).sort();
}

describe('vendor-core.mjs', () => {
  it('copies only the folders a CommonJS back uses, byte for byte, writes SHA256SUMS, and --check passes', () => {
    const { dir, archive } = fixture();
    const target = join(dir, 'core');
    const vendored = run('--from', archive, '--core-dir', target);
    expect(vendored.status).toBe(0);
    expect(vendored.stdout).toContain('vendored core 0.1.0+abc123');
    expect(filesOf(target)).toEqual([
      'MANIFEST.json', 'SHA256SUMS', 'VERSION', 'facade/cjs/index.js', 'facade/cjs/node.js', 'kits/nest/core/schema.js', 'kits/nest/index.js',
      'node/vx_conversation_core.js', 'node/vx_conversation_core_bg.wasm', 'types/index.d.ts',
    ]);
    for (const [file, content] of Object.entries(RELEASE_FILES)) if (existsSync(join(target, file))) expect(readFileSync(join(target, file), 'utf8')).toBe(content);
    expect(existsSync(join(target, 'web'))).toBe(false);
    expect(existsSync(join(target, 'connectors'))).toBe(false);
    expect(run('--check', '--core-dir', target).status).toBe(0);
  });

  it('refuses an archive whose sha256 differs from the SHA256SUMS next to it', () => {
    const { dir, archive } = fixture({ badArchiveSum: true });
    const result = run('--from', archive, '--core-dir', join(dir, 'core'));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('sha256 mismatch');
    expect(existsSync(join(dir, 'core'))).toBe(false);
  });

  it('refuses an archive with no SHA256SUMS next to it', () => {
    const { dir, archive } = fixture();
    rmSync(join(dir, 'SHA256SUMS'));
    const result = run('--from', archive, '--core-dir', join(dir, 'core'));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('no SHA256SUMS');
  });

  it('refuses a file that differs from the archive manifest, an unlisted file and a stamp that disagrees', () => {
    const changed = fixture({ tamper: (pkg) => writeFileSync(join(pkg, 'facade/cjs/index.js'), 'module.exports = { tampered: true };\n') });
    const one = run('--from', changed.archive, '--core-dir', join(changed.dir, 'core'));
    expect(one.status).toBe(1);
    expect(one.stderr).toContain('facade/cjs/index.js does not match the manifest');
    const added = fixture({ tamper: (pkg) => writeFileSync(join(pkg, 'kits/nest/extra.js'), 'x') });
    expect(run('--from', added.archive, '--core-dir', join(added.dir, 'core')).stderr).toContain('does not list');
    const stamped = fixture({ stamp: '0.1.0+other' });
    expect(run('--from', stamped.archive, '--core-dir', join(stamped.dir, 'core')).stderr).toContain('VERSION says');
  });

  it('--check fails on a modified file, a foreign file, a missing file and a missing SHA256SUMS', () => {
    const { dir, archive } = fixture();
    const target = join(dir, 'core');
    expect(run('--from', archive, '--core-dir', target).status).toBe(0);
    const fresh = (name: string): string => {
      const copy = join(dir, name);
      for (const file of filesOf(target)) {
        mkdirSync(dirname(join(copy, file)), { recursive: true });
        copyFileSync(join(target, file), join(copy, file));
      }
      return copy;
    };
    const modified = fresh('modified');
    writeFileSync(join(modified, 'node/vx_conversation_core.js'), 'module.exports = { evil: true };\n');
    expect(run('--check', '--core-dir', modified).stderr).toContain('do not match SHA256SUMS');
    const foreign = fresh('foreign');
    writeFileSync(join(foreign, 'kits/nest/foreign.js'), 'x');
    expect(run('--check', '--core-dir', foreign).status).toBe(1);
    const missing = fresh('missing');
    rmSync(join(missing, 'kits/nest/index.js'));
    expect(run('--check', '--core-dir', missing).status).toBe(1);
    const noSums = fresh('nosums');
    rmSync(join(noSums, 'SHA256SUMS'));
    expect(run('--check', '--core-dir', noSums).stderr).toContain('SHA256SUMS missing');
  });

  it('--check also catches a file edited together with its SHA256SUMS line (the manifest of the archive is the reference)', () => {
    const { dir, archive } = fixture();
    const target = join(dir, 'core');
    expect(run('--from', archive, '--core-dir', target).status).toBe(0);
    const edited = 'module.exports = { edited: true };\n';
    writeFileSync(join(target, 'facade/cjs/node.js'), edited);
    const lines = readFileSync(join(target, 'SHA256SUMS'), 'utf8').split('\n').map((line) => (line.endsWith('  facade/cjs/node.js') ? `${sha(edited)}  facade/cjs/node.js` : line));
    writeFileSync(join(target, 'SHA256SUMS'), lines.join('\n'));
    const result = run('--check', '--core-dir', target);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('differs from the archive');
  });

  it('refuses a manifest of format 1 (an object of path to sha256) when vendoring and when checking', () => {
    const old = fixture({ format: 1 });
    const result = run('--from', old.archive, '--core-dir', join(old.dir, 'core'));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('unsupported manifest format 1');
    const { dir, archive } = fixture();
    const target = join(dir, 'core');
    expect(run('--from', archive, '--core-dir', target).status).toBe(0);
    const manifest = JSON.parse(readFileSync(join(target, 'MANIFEST.json'), 'utf8'));
    const oldManifest = JSON.stringify({ ...manifest, format: 1, files: {} });
    writeFileSync(join(target, 'MANIFEST.json'), oldManifest);
    const lines = readFileSync(join(target, 'SHA256SUMS'), 'utf8').split('\n').map((line) => (line.endsWith('  MANIFEST.json') ? `${sha(oldManifest)}  MANIFEST.json` : line));
    writeFileSync(join(target, 'SHA256SUMS'), lines.join('\n'));
    const checked = run('--check', '--core-dir', target);
    expect(checked.status).toBe(1);
    expect(checked.stderr).toContain('unsupported manifest format 1');
  });

  it('prints a usage and fails without arguments', () => {
    const result = run();
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('usage');
  });

  it('the vendored copy of the module is consistent (--check)', () => {
    const result = run('--check', '--core-dir', realCore);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('coreApi 1');
  });
});
