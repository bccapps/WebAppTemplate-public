/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
//
// lib/deploy-guards.sh and the metrics account of the compose files. Run: node --test scripts/deploy-guards.test.mjs

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { SCRIPTS_DIR } from './deploy-test-kit.mjs';

const LIB = path.join(SCRIPTS_DIR, 'lib/deploy-guards.sh');
const bash = (script, env = {}) => spawnSync('bash', ['-c', `set -euo pipefail\nerr() { printf '%s\\n' "$*" >&2; }\nsource "${LIB}"\n${script}`], {
  env: { PATH: process.env.PATH, HOME: '/home/someone', ...env }, encoding: 'utf8',
});

test('the Cloudflare tool gets its own variables, and none of the back env file', () => {
  const r = bash('dg_wrangler env', {
    CLOUDFLARE_API_TOKEN: 'cf value with spaces', CLOUDFLARE_ACCOUNT_ID: 'acc', JWT_SECRET: 'x', DB_PASSWORD: 'x', PAYPAL_CLIENT_SECRET: 'x', PROMETHEUS_BASIC_AUTH_PASSWORD: 'x',
  });
  assert.equal(r.status, 0, r.stderr);
  const names = r.stdout.split('\n').filter(Boolean).map((line) => line.split('=')[0]);
  assert.match(r.stdout, /^CLOUDFLARE_API_TOKEN=cf value with spaces$/m);
  assert.ok(names.includes('PATH') && names.includes('HOME') && names.includes('CLOUDFLARE_ACCOUNT_ID'));
  assert.deepEqual(names.filter((n) => /SECRET|PASSWORD|DB_/.test(n)), []);
});

test('the exit code and the arguments of the Cloudflare tool are kept', () => {
  const r = bash('dg_wrangler bash -c \'printf "%s|" "$@"; exit 7\' _ pages deploy "a b"');
  assert.equal(r.status, 7);
  assert.equal(r.stdout, 'pages|deploy|a b|');
});

test('Redis published outside the machine needs a password', () => {
  const run = (env, file = 'docker-compose-cloud.yml') => bash(`dg_assert_redis_password "${path.join(SCRIPTS_DIR, file)}"; echo passed`, env);
  for (const bind of ['0.0.0.0', '10.0.0.4', '::']) {
    const r = run({ INFRA_BIND: bind });
    assert.equal(r.status, 1, bind);
    assert.match(r.stderr, /REDIS_PASSWORD is empty/);
    assert.equal(run({ INFRA_BIND: bind, REDIS_PASSWORD: 'set' }).stdout, 'passed\n');
  }
  for (const env of [{}, { INFRA_BIND: '127.0.0.1' }, { INFRA_BIND: '' }, { INFRA_BIND: 'localhost' }]) assert.equal(run(env).stdout, 'passed\n');
  assert.equal(run({ INFRA_BIND: '0.0.0.0' }, 'docker-compose.yml').status, 1);
  // A file that publishes no Redis there is not concerned.
  assert.equal(run({ INFRA_BIND: '0.0.0.0' }, 'docker-compose-hardened.yml').stdout, 'passed\n');
});

test('deploy-full.sh plays both guards', () => {
  const script = readFileSync(path.join(SCRIPTS_DIR, 'deploy-full.sh'), 'utf8');
  assert.match(script, /dr_run dg_wrangler "\$\{WRANGLER_CMD\[@\]\}" pages deploy/);
  assert.match(script, /dg_assert_redis_password "\$\{COMPOSE_FILE_PATH\}"/);
});

for (const file of ['docker-compose.yml', 'docker-compose-cloud.yml']) {
  test(`${file}: back and back-worker do not hold the account that writes the metrics`, () => {
    const text = readFileSync(path.join(SCRIPTS_DIR, file), 'utf8');
    for (const service of ['back', 'back-worker']) {
      const block = text.split(new RegExp(`^  ${service}:\\n`, 'm'))[1].split(/^  [a-z][a-z-]*:\n/m)[0];
      assert.match(block, /^ {6}PROMETHEUS_BASIC_AUTH_USER: ""$/m, service);
      assert.match(block, /^ {6}PROMETHEUS_BASIC_AUTH_PASSWORD: ""$/m, service);
    }
    assert.match(text, /VM_remoteWrite_basicAuth_password: \$\{PROMETHEUS_BASIC_AUTH_PASSWORD\}/);
  });
}
