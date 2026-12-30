/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// lib/env-file.mjs + lib/env-file.sh: an env file is data. Run: node --test env-file.test.mjs

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readEnvFile } from './lib/env-file.mjs';

const LIB = path.join(path.dirname(fileURLToPath(import.meta.url)), 'lib/env-file.sh');
const read = (text, env = { HOME: '/home/me' }) => Object.fromEntries(readEnvFile(text, env).entries);

function shell(text, script) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'env-file-'));
  try {
    writeFileSync(path.join(dir, '.env'), text);
    const { status, stdout, stderr } = spawnSync('bash', ['-c', `set -euo pipefail; source "${LIB}"; ${script}`], { cwd: dir, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: '/home/me', TMPDIR: dir } });
    return { status, stdout, stderr, ran: existsSync(path.join(dir, 'ran')) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// What an env file holds in real life, once per way of writing it.
const REAL = [
  '# a comment', '', 'PLAIN=value', 'EMPTY=', 'export EXPORTED=yes', '  INDENTED=1', 'COMMENTED=value   # why', 'HASH=a#b', 'URL=https://x.test/a?b=1',
  `SINGLE='$NOT read \`here\` \\n'`, 'DOUBLE="two words # kept"', 'APP=hub', 'DIR=/srv/$APP/${APP}_x', 'QUOTED="$APP-${APP}"', 'ESCAPED="a\\"b\\\\c\\$d\\e"', 'BARE=a\\ b\\$c',
  `JOINED="a"'b'c`, 'DOLLAR=a$', 'DOLLAR2="a$ b"', 'KEY=~/.ssh/id', 'NOT_HOME=a~b', 'LINES="one\ntwo"', 'GLOB=*.[a-z]?', 'EQUALS=a=b=', 'ACCENT=é', '',
].join('\n');

test('gives what `source` gave for a real env file', () => {
  const names = Object.keys(read(REAL)).join(' ');
  const print = `for n in ${names}; do printf '%s=%s\\0' "$n" "\${!n}"; done`;
  const sourced = shell(REAL, `source ./.env; ${print}`);
  const loaded = shell(REAL, `load_env_file ./.env; ${print}`);
  assert.equal(names.split(' ').length, 23);
  assert.deepEqual([loaded.status, loaded.stderr], [0, '']);
  assert.equal(loaded.stdout, sourced.stdout);
});

test('runs nothing, sets nothing, and says the line and the name but never the value', () => {
  const lines = [
    'A=$(touch ran)', 'A="$(touch ran)"', 'A=`touch ran`', 'A="`touch ran`"', 'touch ran', 'A=1 touch ran', 'A=1; touch ran', 'A=1 && touch ran', 'A=1 | touch ran', 'A=<(touch ran)',
    'A=(touch ran)', '. ./x', 'function f { touch ran; }', 'A=${B:-$(touch ran)}', 'A=${B:-x}', "A=$'touch'", 'A=$1', 'A=$[1+1]', 'A=$$', 'A="open', "A='open", 'A = 1', 'A+=1', 'A[0]=1', 'A=$NOWHERE', 'A=pass$touchword', 'A=~root/x',
  ];
  for (const line of lines) {
    const { status, stdout, stderr, ran } = shell(`FIRST=secret-value\n${line}\n`, 'load_env_file ./.env || { echo "refused ${FIRST:-unset}"; exit 1; }');
    assert.deepEqual([line, status, stdout, ran], [line, 1, 'refused unset\n', false]);
    assert.match(stderr, /line 2/);
    assert.doesNotMatch(stderr, /secret-value|touch/);
  }
});

test('leaves out what would make another program run or another version ship, and says so', () => {
  const names = ['Npm_Config_script_shell', 'NAPI_RS_NATIVE_LIBRARY_PATH', 'ESBUILD_BINARY_PATH', 'GIT_REPLACE_REF_BASE', 'DEPLOY_FROM_MAIN_COPY', 'PATH', 'BASH_ENV', 'LD_PRELOAD', 'DYLD_INSERT_LIBRARIES', 'NODE_OPTIONS', 'npm_config_script_shell', 'GIT_SSH_COMMAND', 'GIT_CONFIG_COUNT', 'DOCKER_CONFIG', 'SCRIPT_DIR', 'DEPLOY_GIT_REF', 'DEPLOY_REVISION', 'DEPLOY_FROM_MAIN_TREE', 'DFM_TREE', 'RESTORE_DB', '__EF_READER'];
  const { entries, skipped } = readEnvFile([...names.map((name) => `${name}=/tmp/x`), 'DB_PATH=./x.db', 'DEPLOY_FROM_MAIN=true', 'PATHS=a'].join('\n'), {});
  assert.deepEqual(skipped, names);
  assert.deepEqual(entries.map(([name]) => name), ['DB_PATH', 'DEPLOY_FROM_MAIN', 'PATHS']);
  assert.deepEqual(readEnvFile("STARTED_PG='a[$(touch ran)]'\nJSON='[1]'", {}), { entries: [['JSON', '[1]']], skipped: ['STARTED_PG'] });
  const { status, stdout, stderr } = shell('PATH=/tmp/evil\nA=1\n', 'load_env_file ./.env; echo "$A $(command -v node >/dev/null && echo found)"');
  assert.deepEqual([status, stdout], [0, '1 found\n']);
  assert.match(stderr, /PATH not taken from this file/);
  assert.doesNotMatch(stderr, /evil/);
});

test('a hook stays inside the project, a user or a host is no option of ssh', () => {
  assert.deepEqual(read('PRE_DEPLOY_HOOK=./scripts-local/x.sh\nBACK_BUILD_HOOK='), { PRE_DEPLOY_HOOK: './scripts-local/x.sh', BACK_BUILD_HOOK: '' });
  for (const line of ['PRE_DEPLOY_HOOK=/tmp/x.sh', 'BACK_BUILD_HOOK=../x.sh', 'RUNNER_PROVISION_HOOK=a/../../x', 'REMOTE_USER=-oProxyCommand=x', 'DEPLOY_BUILDER="-oX"']) assert.throws(() => read(line), /line 1/);
});

test('what goes into the command line of a host is plain, what is counted is a number', () => {
  assert.equal(read("REMOTE_APP_DIR='~/apps/my app'\nBACK_HOSTS=root@1.2.3.4:22,[::1]\nNODE_PORT=3000,3001\nBACK_REPLICAS=\nPASSWORD='a;b$c'").PASSWORD, 'a;b$c');
  for (const line of [`REMOTE_APP_DIR="/srv/x'; touch ran; '"`, "PROJECT_NAME='a$(touch ran)'", "DEPLOY_REGISTRY='x y;z'", 'BACK_REPLICAS=BASH_VERSINFO[0]', 'BACK_SSH_PORT=x', 'BACK_HOSTS=1.2.3.4,-oProxyCommand=x@h', 'BACK_HOSTS=me@-oX', "DB_USER='a\nb'"]) assert.throws(() => read(line), /line 1 \(\w+\)/, line);
});

test('refuses what is no text: a NUL ends a value for the script, a byte that is no UTF-8 would change a password', () => {
  for (const bytes of [Buffer.from('A=1\0BASH_ENV\0./x\n'), Buffer.from('A="1\0DEPLOY_GIT_REF\0dev"\n'), Buffer.from([0x41, 0x3d, 0xe9, 0x0a])]) {
    const { status, stdout, stderr } = shell(bytes, 'load_env_file ./.env || { echo "refused ${A:-unset} ${BASH_ENV:-unset}"; exit 1; }');
    assert.deepEqual([status, stdout], [1, 'refused unset unset\n']);
    assert.match(stderr, /not a UTF-8 text/);
  }
  assert.throws(() => readEnvFile('A=1\0B', {}), /UTF-8/);
});

test('no script runs an env file: each one sources scripts of lib/ only, by their name', () => {
  const dir = path.dirname(LIB);
  const scripts = [path.join(dir, '..'), dir].flatMap((folder) => readdirSync(folder).filter((name) => name.endsWith('.sh')).map((name) => path.join(folder, name)));
  assert.ok(scripts.length > 20);
  for (const file of scripts) {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const sourced = /^(?:[^#]*(?:[;&|({!]|\b(?:then|do|else|if|while|until)\s))?\s*(?:source|\.)\s+(["']?[$/~.\w][^;]*?)\s*(?:;.*)?$/.exec(line)?.[1];
      if (sourced) assert.match(sourced, /\/[\w-]+\.sh["']?$/, `${path.basename(file)}: ${line.trim()}`);
    }
  }
});

test('--no-export keeps the values in the script; a missing file is refused', () => {
  assert.equal(shell('A=1\n', 'load_env_file ./.env --no-export; echo "$A"; bash -c \'echo "${A:-none}"\'').stdout, '1\nnone\n');
  assert.equal(shell('A=1\n', 'load_env_file ./.env; bash -c \'echo "${A:-none}"\'').stdout, '1\n');
  assert.equal(shell('', 'load_env_file ./nowhere').status, 1);
});
