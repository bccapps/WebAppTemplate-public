/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { collectRequiredEnv, findMissing, formatMissing, main, parseEnvFile } from './check-required-env.mjs';

const SALT = { name: 'CRYPT_DB_DERIVATION_SALT', generate: 'openssl rand -hex 32', hint: 'Per-deployment salt.' };

/** A project with `back/.libs/vx-public/nest/<id>/module.json` per module and a shared-modules.json listing `linked`. */
function project(modules, linked = Object.keys(modules)) {
  const root = mkdtempSync(path.join(tmpdir(), 'cre-'));
  for (const [id, manifest] of Object.entries(modules)) {
    const dir = path.join(root, 'back/.libs/vx-public/nest', id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'module.json'), JSON.stringify({ id, ...manifest }));
  }
  writeFileSync(path.join(root, 'shared-modules.json'), JSON.stringify({ nestcommon: linked }));
  return root;
}

const run = (args, env = {}) => {
  const errors = [];
  const code = main(args, { env, stderr: (text) => errors.push(text) });
  return { code, err: errors.join('\n') };
};

test('parseEnvFile: export, quotes, comments, blank values, last assignment wins', () => {
  const values = parseEnvFile(['# A=1', 'A=plain', 'export B="quoted value" # c', "C='single'", 'D=', 'E=x # trailing', 'F=1', 'F=2', 'not a line', '  G = spaced  ', 'H=a#b'].join('\r\n'));
  assert.deepEqual(Object.fromEntries(values), { A: 'plain', B: 'quoted value', C: 'single', D: '', E: 'x', F: '2', G: 'spaced', H: 'a#b' });
});

test('collectRequiredEnv: only linked modules, one entry per name, modules listed', () => {
  const root = project(
    { conversation: { requiredEnv: [SALT] }, other: { requiredEnv: [SALT, { name: 'OTHER_KEY', generate: 'uuidgen' }] }, unlinked: { requiredEnv: [{ name: 'NOPE', generate: 'x' }] }, plain: {} },
    ['conversation', 'other', 'plain'],
  );
  const required = collectRequiredEnv(root, 'back');
  assert.deepEqual(required.map((r) => [r.name, r.modules]), [['CRYPT_DB_DERIVATION_SALT', ['conversation', 'other']], ['OTHER_KEY', ['other']]]);
  assert.deepEqual(collectRequiredEnv(root, 'front'), [], 'no front list in shared-modules.json: nothing to check');
  rmSync(root, { recursive: true });
});

test('collectRequiredEnv: an invalid entry is a setup error, no shared-modules.json is no requirement', () => {
  const root = project({ bad: { requiredEnv: [{ name: 'lower', generate: 'x' }] } });
  assert.throws(() => collectRequiredEnv(root, 'back'), /invalid requiredEnv entry/);
  rmSync(root, { recursive: true });
  const empty = mkdtempSync(path.join(tmpdir(), 'cre-'));
  assert.deepEqual(collectRequiredEnv(empty, 'back'), []);
  rmSync(empty, { recursive: true });
});

test('findMissing: blank counts as missing, a file wins over the process env, the process env fills in unless ignored', () => {
  const required = [{ ...SALT, modules: ['conversation'] }];
  const file = (text) => [parseEnvFile(text)];
  assert.equal(findMissing(required, file('CRYPT_DB_DERIVATION_SALT=abc'), null).length, 0);
  for (const blank of ['', '   ', '""', "' '"]) assert.equal(findMissing(required, file(`CRYPT_DB_DERIVATION_SALT=${blank}`), null).length, 1, blank);
  assert.equal(findMissing(required, file('# CRYPT_DB_DERIVATION_SALT=abc'), null).length, 1, 'a commented line is absent');
  assert.equal(findMissing(required, file('OTHER=1'), { CRYPT_DB_DERIVATION_SALT: 'from-env' }).length, 0);
  assert.equal(findMissing(required, file('OTHER=1'), null).length, 1, 'process env ignored (deploy)');
  assert.equal(findMissing(required, file('CRYPT_DB_DERIVATION_SALT='), { CRYPT_DB_DERIVATION_SALT: 'from-env' }).length, 1, 'the file decides');
  assert.equal(findMissing(required, [parseEnvFile('CRYPT_DB_DERIVATION_SALT='), parseEnvFile('CRYPT_DB_DERIVATION_SALT=later')], null).length, 0, 'later file wins');
});

test('main: exit 1 with name, module, command and file when missing; exit 0 when present; never a value', () => {
  const root = project({ conversation: { requiredEnv: [SALT] } });
  const envFile = path.join(root, 'back/.env.dev');
  writeFileSync(envFile, 'CRYPT_DB_MASTER_KEY=master-secret-value\n');
  const missing = run(['back', '--root', root, 'back/.env.dev']);
  assert.equal(missing.code, 1);
  for (const part of ['CRYPT_DB_DERIVATION_SALT', '"conversation"', 'openssl rand -hex 32', 'Per-deployment salt.', 'back/.env.dev', 'CRYPT_DB_DERIVATION_SALT=<value>']) assert.ok(missing.err.includes(part), `${part} in:\n${missing.err}`);
  assert.ok(!missing.err.includes('master-secret-value'));
  writeFileSync(envFile, 'CRYPT_DB_DERIVATION_SALT=abc123\n');
  assert.deepEqual(run(['back', '--root', root, 'back/.env.dev']), { code: 0, err: '' });
  writeFileSync(envFile, '');
  assert.equal(run(['back', '--root', root, 'back/.env.dev'], { CRYPT_DB_DERIVATION_SALT: 'shell' }).code, 0, 'dev: the shell environment counts');
  assert.equal(run(['back', '--root', root, '--no-process-env', 'back/.env.dev'], { CRYPT_DB_DERIVATION_SALT: 'shell' }).code, 1, 'deploy: only the file ships');
  assert.equal(run(['back', '--root', root, 'back/missing.env']).code, 1, 'a missing file is an empty one');
  rmSync(root, { recursive: true });
});

test('main: usage errors exit 2; a project without requirement exits 0', () => {
  assert.equal(run([]).code, 2);
  assert.equal(run(['middle', 'x']).code, 2);
  assert.equal(run(['back']).code, 2);
  assert.equal(run(['back', '--nope', 'x']).code, 2);
  const root = project({ plain: {} });
  assert.equal(run(['back', '--root', root, 'back/.env']).code, 0);
  rmSync(root, { recursive: true });
});

test('formatMissing: several variables, plural wording, several modules', () => {
  const text = formatMissing([{ ...SALT, modules: ['a', 'b'] }, { name: 'X_KEY', generate: 'uuidgen', hint: '', modules: ['a'] }], 'back/.env');
  assert.match(text, /2 variables required/);
  assert.match(text, /required by module "a", "b"/);
  assert.match(text, /Generate a value:  uuidgen/);
});
