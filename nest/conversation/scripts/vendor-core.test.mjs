/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { checkVendored, listFiles, main, vendor, verifyArchive } from './vendor-core.mjs';

const sha = (buffer) => createHash('sha256').update(buffer).digest('hex');

const BASE_FILES = {
  VERSION: '0.1.0+abc1234\n',
  'package.json': '{ "name": "@vx/conversation-core-release" }\n',
  'types/index.d.ts': "export declare const CORE_API = 1;\nexport declare const SCHEMA_VERSION = '1.5.0';\n",
  'facade/cjs/index.js': '"use strict";\nexports.x = 1;\n',
  'facade/cjs/node.js': '"use strict";\nexports.node = true;\n',
  'node/core_bg.wasm': Buffer.from([0, 97, 115, 109, 1, 0, 0, 0, 255, 254]),
  'kits/nest/index.js': '"use strict";\nexports.kit = true;\n',
  'kits/nest/host/ConversationHost.js': '"use strict";\n',
};

/** A throwaway release archive with its `SHA256SUMS`, built like upstream's `package.sh` (package/ root, manifest format 2). */
function buildArchive(root, { files = BASE_FILES, manifest = {}, name = 'vx-conversation-core-0.1.0-wasm.tgz' } = {}) {
  const pkg = join(root, 'build', 'package');
  rmSync(join(root, 'build'), { recursive: true, force: true });
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(pkg, path)), { recursive: true });
    writeFileSync(join(pkg, path), content);
  }
  const listing = Object.keys(files).sort().map((path) => ({ sha256: sha(readFileSync(join(pkg, path))), path }));
  const body = { name: 'vx-conversation-core', format: 2, version: '0.1.0', stamp: '0.1.0+abc1234', coreApi: 1, schemaVersion: '1.5.0', wasmBindgen: '0.2.100', files: listing, ...manifest };
  writeFileSync(join(pkg, 'MANIFEST.json'), `${JSON.stringify(body, null, 2)}\n`);
  mkdirSync(join(root, 'dist'), { recursive: true });
  const archive = join(root, 'dist', name);
  execFileSync('tar', ['czf', archive, '-C', join(root, 'build'), 'package']);
  writeFileSync(join(root, 'dist', 'SHA256SUMS'), `${sha(readFileSync(archive))}  ${name}\n`);
  return archive;
}

function fixture(options) {
  const root = mkdtempSync(join(tmpdir(), 'vendor-core-test-'));
  const archive = buildArchive(root, options);
  return { root, archive, dest: join(root, 'core') };
}

test('vendors every file of the archive byte for byte and writes a SHA256SUMS that --check accepts', () => {
  const { root, archive, dest } = fixture();
  const result = vendor({ archive, dest });
  assert.equal(result.stamp, '0.1.0+abc1234');
  assert.equal(result.files, Object.keys(BASE_FILES).length + 1);
  for (const [path, content] of Object.entries(BASE_FILES)) assert.deepEqual(readFileSync(join(dest, path)), Buffer.from(content));
  assert.ok(existsSync(join(dest, 'SHA256SUMS')));
  assert.deepEqual(checkVendored(dest), []);
  assert.equal(main(['--check', '--dest', dest]), 0);
  rmSync(root, { recursive: true });
});

test('is generic over the archive folders: a richer archive is vendored with no change', () => {
  const richer = { ...BASE_FILES, 'connectors/telegram/cjs/index.js': '"use strict";\n', 'kits/react/index.js': 'export {};\n', 'kits/messages/conversation.fr.json': '{}\n' };
  const { root, archive, dest } = fixture({ files: richer });
  vendor({ archive, dest });
  assert.deepEqual(listFiles(dest).filter((file) => file !== 'SHA256SUMS' && file !== 'MANIFEST.json'), Object.keys(richer).sort());
  assert.deepEqual(checkVendored(dest), []);
  rmSync(root, { recursive: true });
});

test('--only and --skip select path prefixes, always keep VERSION and MANIFEST.json, and stay checkable', () => {
  const { root, archive, dest } = fixture();
  vendor({ archive, dest, only: ['kits/nest', 'node'] });
  assert.deepEqual(listFiles(dest), ['MANIFEST.json', 'SHA256SUMS', 'VERSION', 'kits/nest/host/ConversationHost.js', 'kits/nest/index.js', 'node/core_bg.wasm']);
  assert.deepEqual(checkVendored(dest), []);
  vendor({ archive, dest, skip: ['node', 'facade'] });
  assert.ok(!existsSync(join(dest, 'node')) && !existsSync(join(dest, 'facade')));
  assert.deepEqual(checkVendored(dest), []);
  vendor({ archive, dest, skip: ['kits/*/host', 'f*e'] });
  assert.ok(!existsSync(join(dest, 'kits/nest/host')) && existsSync(join(dest, 'kits/nest/index.js')) && !existsSync(join(dest, 'facade')) && existsSync(join(dest, 'node')));
  vendor({ archive, dest, skip: ['kits/ne'] });
  assert.ok(existsSync(join(dest, 'kits/nest/index.js')));
  rmSync(root, { recursive: true });
});

test('the CLI default skips what only a browser reads (BACK_SKIP), --all copies everything', () => {
  const richer = { ...BASE_FILES, 'web/index.js': 'export {};\n', 'facade/esm/index.js': 'export {};\n', 'connectors/telegram/cjs/index.js': '"use strict";\n', 'connectors/telegram/esm/index.js': 'export {};\n', 'kits/react/index.js': 'export {};\n', 'kits/messages/conversation.en.json': '{}\n' };
  const { root, archive, dest } = fixture({ files: richer });
  assert.equal(main(['--from', archive, '--dest', dest]), 0);
  const kept = listFiles(dest);
  for (const path of ['web/index.js', 'facade/esm/index.js', 'connectors/telegram/esm/index.js', 'kits/react/index.js', 'kits/messages/conversation.en.json']) assert.ok(!kept.includes(path), path);
  for (const path of ['connectors/telegram/cjs/index.js', 'facade/cjs/index.js', 'kits/nest/index.js', 'node/core_bg.wasm']) assert.ok(kept.includes(path), path);
  assert.deepEqual(checkVendored(dest), []);
  assert.equal(main(['--from', archive, '--dest', dest, '--all']), 0);
  assert.ok(listFiles(dest).includes('web/index.js'));
  rmSync(root, { recursive: true });
});

test('refuses a file modified, added or missing in the copy', () => {
  const { root, archive, dest } = fixture();
  vendor({ archive, dest });
  writeFileSync(join(dest, 'facade/cjs/index.js'), '"use strict";\nexports.x = 2;\n');
  assert.match(checkVendored(dest).join('\n'), /modified: facade\/cjs\/index\.js/);
  vendor({ archive, dest });
  writeFileSync(join(dest, 'facade/cjs/extra.js'), 'x');
  assert.match(checkVendored(dest).join('\n'), /not in SHA256SUMS: facade\/cjs\/extra\.js/);
  vendor({ archive, dest });
  rmSync(join(dest, 'kits/nest/index.js'));
  assert.match(checkVendored(dest).join('\n'), /missing: kits\/nest\/index\.js/);
  assert.equal(main(['--check', '--dest', dest]), 1);
  rmSync(root, { recursive: true });
});

test('refuses a file removed AND its SHA256SUMS line rewritten (the manifest still lists it)', () => {
  const { root, archive, dest } = fixture();
  vendor({ archive, dest });
  rmSync(join(dest, 'facade/cjs/node.js'));
  const lines = readFileSync(join(dest, 'SHA256SUMS'), 'utf8').split('\n').filter((line) => line !== '' && !line.endsWith('facade/cjs/node.js'));
  writeFileSync(join(dest, 'SHA256SUMS'), `${lines.join('\n')}\n`);
  assert.match(checkVendored(dest).join('\n'), /missing from a directory kept: facade\/cjs\/node\.js/);
  rmSync(root, { recursive: true });
});

test('refuses a file tampered with AND its SHA256SUMS line rewritten (the manifest still holds the real sum)', () => {
  const { root, archive, dest } = fixture();
  vendor({ archive, dest });
  writeFileSync(join(dest, 'kits/nest/index.js'), '"use strict";\nexports.kit = false;\n');
  writeFileSync(join(dest, 'SHA256SUMS'), listFiles(dest).filter((file) => file !== 'SHA256SUMS').map((file) => `${sha(readFileSync(join(dest, file)))}  ${file}`).join('\n') + '\n');
  assert.match(checkVendored(dest).join('\n'), /differs from the manifest: kits\/nest\/index\.js/);
  rmSync(root, { recursive: true });
});

test('refuses an archive whose sha256 is not the one of the SHA256SUMS next to it', () => {
  const { root, archive, dest } = fixture();
  writeFileSync(join(root, 'dist', 'SHA256SUMS'), `${'0'.repeat(64)}  vx-conversation-core-0.1.0-wasm.tgz\n`);
  assert.throws(() => vendor({ archive, dest }), /sha256 mismatch/);
  assert.ok(!existsSync(dest));
  rmSync(join(root, 'dist', 'SHA256SUMS'));
  assert.throws(() => vendor({ archive, dest }), /no SHA256SUMS/);
  rmSync(root, { recursive: true });
});

test('refuses a manifest of another format and an archive that does not match its manifest', () => {
  for (const [options, message] of [
    [{ manifest: { format: 1 } }, /unknown manifest format 1/],
    [{ manifest: { coreApi: 2 } }, /coreApi differs/],
    [{ manifest: { schemaVersion: '9.9.9' } }, /schemaVersion differs/],
  ]) {
    const { root, archive, dest } = fixture(options);
    assert.throws(() => vendor({ archive, dest }), message);
    assert.ok(!existsSync(dest));
    rmSync(root, { recursive: true });
  }
  const { root, archive } = fixture();
  const pkg = join(root, 'build', 'package');
  writeFileSync(join(pkg, 'facade/cjs/index.js'), 'tampered');
  assert.match(verifyArchive(pkg).join('\n'), /modified: facade\/cjs\/index\.js/);
  writeFileSync(join(pkg, 'facade/cjs/new.js'), 'x');
  rmSync(join(pkg, 'node/core_bg.wasm'));
  const problems = verifyArchive(pkg).join('\n');
  assert.match(problems, /not in the manifest: facade\/cjs\/new\.js/);
  assert.match(problems, /missing: node\/core_bg\.wasm/);
  assert.ok(archive);
  rmSync(root, { recursive: true });
});

test('CLI exit codes: 2 without --from, 1 on a refused archive, 0 on success; a rerun replaces the copy', () => {
  const { root, archive, dest } = fixture();
  assert.equal(main(['--dest', dest]), 2);
  assert.equal(main(['--from', archive, '--dest', dest]), 0);
  writeFileSync(join(dest, 'stale.txt'), 'stale');
  assert.equal(main(['--from', archive, '--dest', dest]), 0);
  assert.ok(!existsSync(join(dest, 'stale.txt')));
  assert.equal(main(['--from', join(root, 'missing.tgz'), '--dest', dest]), 1);
  rmSync(root, { recursive: true });
});
