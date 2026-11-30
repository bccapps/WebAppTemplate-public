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
import { collectRequiredEnv, findInterpolated, findMissing, formatMissing, main, parseEnvEntries, parseEnvFile } from './check-required-env.mjs';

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

const LEGACY = { ...SALT, allowEmptyWhen: 'CRYPT_DB_LEGACY_EMPTY_SALT=true' };

test('collectRequiredEnv: allowEmptyWhen is kept, validated, and dropped when two modules disagree', () => {
  const root = project({ common: { requiredEnv: [LEGACY] }, same: { requiredEnv: [LEGACY] } });
  assert.equal(collectRequiredEnv(root, 'back')[0].allowEmptyWhen, LEGACY.allowEmptyWhen, 'same condition everywhere: kept');
  rmSync(root, { recursive: true });
  const strict = project({ common: { requiredEnv: [LEGACY] }, conversation: { requiredEnv: [SALT] } });
  assert.equal(collectRequiredEnv(strict, 'back')[0].allowEmptyWhen, undefined, 'one module without it: the strictest wins');
  rmSync(strict, { recursive: true });
  for (const bad of ['CRYPT_DB_LEGACY_EMPTY_SALT', 'lower=true', 'X=', 3]) {
    const root2 = project({ common: { requiredEnv: [{ ...SALT, allowEmptyWhen: bad }] } });
    assert.throws(() => collectRequiredEnv(root2, 'back'), /invalid requiredEnv entry/, String(bad));
    rmSync(root2, { recursive: true });
  }
});

test('findMissing: a blank value passes only while the allowEmptyWhen condition holds (file or process env, case-insensitive)', () => {
  const required = [{ ...LEGACY, modules: ['common'] }];
  const file = (text) => [parseEnvFile(text)];
  assert.equal(findMissing(required, file('CRYPT_DB_DERIVATION_SALT=\nCRYPT_DB_LEGACY_EMPTY_SALT=true'), null).length, 0);
  assert.equal(findMissing(required, file('CRYPT_DB_LEGACY_EMPTY_SALT= TRUE '), null).length, 0, 'absent salt, opt-in set');
  assert.equal(findMissing(required, file('CRYPT_DB_DERIVATION_SALT='), { CRYPT_DB_LEGACY_EMPTY_SALT: 'true' }).length, 0, 'opt-in from the process env');
  assert.equal(findMissing(required, file('CRYPT_DB_DERIVATION_SALT='), null).length, 1, 'no opt-in');
  for (const other of ['false', '1', 'yes', '']) {
    assert.equal(findMissing(required, file(`CRYPT_DB_DERIVATION_SALT=\nCRYPT_DB_LEGACY_EMPTY_SALT=${other}`), null).length, 1, other);
  }
  assert.equal(findMissing([{ ...SALT, modules: ['x'] }], file('CRYPT_DB_DERIVATION_SALT=\nCRYPT_DB_LEGACY_EMPTY_SALT=true'), null).length, 1, 'no allowEmptyWhen: no exception');
});

test('main: the opt-in makes a blank salt pass; the refusal mentions it', () => {
  const root = project({ common: { requiredEnv: [LEGACY] } });
  const envFile = path.join(root, 'back/.env');
  writeFileSync(envFile, 'CRYPT_DB_DERIVATION_SALT=\n');
  const refused = run(['back', '--root', root, '--no-process-env', 'back/.env']);
  assert.equal(refused.code, 1);
  assert.ok(refused.err.includes('CRYPT_DB_LEGACY_EMPTY_SALT=true'), refused.err);
  writeFileSync(envFile, 'CRYPT_DB_DERIVATION_SALT=\nCRYPT_DB_LEGACY_EMPTY_SALT=true\n');
  assert.deepEqual(run(['back', '--root', root, '--no-process-env', 'back/.env']), { code: 0, err: '' });
  rmSync(root, { recursive: true });
});

test('parseEnvEntries: the quoting of each value', () => {
  const entries = parseEnvEntries(["A='x'", 'B="y"', 'C=z', 'D=']. join('\n'));
  assert.deepEqual(Object.fromEntries([...entries].map(([k, v]) => [k, v.quote])), { A: "'", B: '"', C: '', D: '' });
});

test('findInterpolated / main: ${ or $( outside single quotes is refused, name and file only, never the value', () => {
  const required = [{ ...SALT, modules: ['common'] }];
  const files = (text, file = 'back/.env') => [{ file, entries: parseEnvEntries(text) }];
  for (const value of ['ab${HOME}cd', '"ab${X}"', '$(whoami)', '"x$(id)"']) {
    assert.deepEqual(findInterpolated(required, files(`CRYPT_DB_DERIVATION_SALT=${value}`)), [{ name: 'CRYPT_DB_DERIVATION_SALT', file: 'back/.env' }], value);
  }
  for (const value of ["'ab${HOME}cd'", "'$(whoami)'", 'plain$value', 'a$b{c}', '']) {
    assert.deepEqual(findInterpolated(required, files(`CRYPT_DB_DERIVATION_SALT=${value}`)), [], value);
  }
  assert.deepEqual(findInterpolated(required, [...files('CRYPT_DB_DERIVATION_SALT=${A}', 'a'), ...files("CRYPT_DB_DERIVATION_SALT='${A}'", 'b')]), [], 'the deciding file is the last one');
  const root = project({ common: { requiredEnv: [SALT] } });
  writeFileSync(path.join(root, 'back/.env'), 'CRYPT_DB_DERIVATION_SALT=secret${PART}tail\n');
  const refused = run(['back', '--root', root, '--no-process-env', 'back/.env']);
  assert.equal(refused.code, 1);
  assert.ok(refused.err.includes('CRYPT_DB_DERIVATION_SALT') && refused.err.includes('back/.env') && refused.err.includes('single quotes'), refused.err);
  assert.ok(!refused.err.includes('secret') && !refused.err.includes('tail'), 'never the value');
  writeFileSync(path.join(root, 'back/.env'), "CRYPT_DB_DERIVATION_SALT='secret${PART}tail'\n");
  assert.equal(run(['back', '--root', root, '--no-process-env', 'back/.env']).code, 0);
  rmSync(root, { recursive: true });
});

test('run.sh prod|preprod: a missing required variable stops the deploy BEFORE the migrations', async () => {
  const { makeProject } = await import('./deploy-test-kit.mjs');
  for (const [target, envFile] of [['prod', 'back/.env'], ['preprod', 'back/.env.preprod']]) {
    const p = makeProject({ engine: 'postgres' });
    try {
      const dir = path.join(p.root, 'back/.libs/vx-public/nest/common');
      mkdirSync(dir, { recursive: true });
      writeFileSync(path.join(dir, 'module.json'), JSON.stringify({ id: 'common', requiredEnv: [SALT] }));
      writeFileSync(path.join(p.root, 'shared-modules.json'), JSON.stringify({ nestcommon: ['common'] }));
      const r = p.run([target, '--migrate', '--no-update-common', '--target=back']);
      assert.notEqual(r.status, 0, r.out);
      assert.ok(r.out.includes('CRYPT_DB_DERIVATION_SALT') && r.out.includes(envFile), r.out);
      assert.equal(p.logLines().filter((l) => l.startsWith('migrate-db.sh')).length, 0, `${target}: no migration ran`);
    } finally { p.cleanup(); }
  }
});
