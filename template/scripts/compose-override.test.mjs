/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Tests of the project compose override (COMPOSE_OVERRIDE_FILE, default scripts-local/docker-compose.override.yml;
// lib/compose-file.sh -> run.sh / deploy-full.sh / lib/deploy-versions.sh / migrate-db.sh / restart.sh). Offline: the resolver
// is sourced from bash in a throw-away directory, the scripts run against the stub binaries of deploy-test-kit.mjs.
//
// The proof that the override applies to EVERY compose call: a `docker` wrapper (written below, around the kit's stub) records,
// for each `docker compose` call, the files Compose loads for it — the named ones (`-f` / `--file`), else docker-compose.yml plus
// docker-compose.override.yml of --project-directory when present (the rule checked against the real Compose CLI by the last
// test of this file, skipped without the Docker CLI).
//
// Run: node --test scripts/compose-override.test.mjs   (needs bash and python3; the last test needs `docker compose`, no daemon)

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { BACK_PROJECT, SCRIPTS_DIR, makeProject, write } from './deploy-test-kit.mjs';

const HARDENED = 'scripts/docker-compose-hardened.yml';
const DEFAULT_OVERRIDE = 'scripts-local/docker-compose.override.yml';
const strip = (s) => s.replace(/\x1b\[[0-9;]*m/g, '');
const stage = (text) => text.replaceAll('../back', './back').replaceAll('../front', './front');

// A realistic override: a socket directory and a group for the back service (the Signal case), plus a `../back` path that
// must be rewritten like the ones of the main file.
const OVERRIDE = `services:
  back:
    group_add:
      - "\${SIGNAL_SOCKET_GID:-990}"
    volumes:
      - /srv/vx-signal/run:/run/vx-signal
    build:
      context: ../back
`;

const hardenedSource = stage(readFileSync(path.join(SCRIPTS_DIR, 'docker-compose-hardened.yml'), 'utf8'));
const defaultSource = stage(readFileSync(path.join(SCRIPTS_DIR, 'docker-compose.yml'), 'utf8'));
// Variables docker-compose-hardened.yml requires (same fixtures as harden-flag.test.mjs).
const HARDENED_VARS = [
  'FRONT_HOSTS=10.0.0.1', 'HARDEN_RUNTIME_UID=61000', 'HARDEN_RUNTIME_GID=61000', 'HARDEN_SUBNET=10.231.73.0/24',
  'HARDEN_FRONT_IP=10.231.73.10', 'HARDEN_BACK_LB_IP=10.231.73.11', 'HARDEN_BACK_LB_REALIP="set_real_ip_from 198.51.100.7;"',
  'REDIS_PORT=4733', `REDIS_PASSWORD=FAKE${'redis'}`,
].join('\n');

// ---------------------------------------------------------------------------------------------------------------------------------
// The resolver and the staging function (lib/compose-file.sh), sourced in a project directory.
// ---------------------------------------------------------------------------------------------------------------------------------

/** Runs `snippet` after sourcing the library, in a temp project dir holding `files` ({path: content}). */
function bash(snippet, { env = {}, files = {} } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'co-'));
  try {
    for (const [f, c] of Object.entries(files)) write(path.join(root, f), c);
    const r = spawnSync('bash', ['-c', `set -euo pipefail; source "${SCRIPTS_DIR}/lib/compose-file.sh"; ${snippet}`], {
      cwd: root, env: { PATH: process.env.PATH, HOME: root, ...env }, encoding: 'utf8',
    });
    return { status: r.status, out: r.stdout, err: r.stderr, root };
  } finally { rmSync(root, { recursive: true, force: true }); }
}

const RESOLVE = 'resolve_compose_override_path; printf "%s" "${COMPOSE_OVERRIDE_PATH}"';

test('resolver: unset variable and no default file = no override (nothing changes)', () => {
  const r = bash(RESOLVE);
  assert.equal(r.status, 0, r.err);
  assert.equal(r.out, '');
  assert.equal(r.err, '');
});

test('resolver: unset variable + the default file present = the default file', () => {
  const r = bash(RESOLVE, { files: { [DEFAULT_OVERRIDE]: OVERRIDE } });
  assert.equal(r.status, 0, r.err);
  assert.equal(r.out, DEFAULT_OVERRIDE);
});

test('resolver: an explicit path wins over the default file, with or without ./', () => {
  const files = { [DEFAULT_OVERRIDE]: 'a: 1\n', 'deploy/o.yml': 'b: 2\n' };
  for (const v of ['deploy/o.yml', './deploy/o.yml']) {
    const r = bash(RESOLVE, { env: { COMPOSE_OVERRIDE_FILE: v }, files });
    assert.equal(r.status, 0, r.err);
    assert.equal(r.out, 'deploy/o.yml', v);
  }
});

test('resolver: an explicit file that does not exist stops the script (exit 1), no fallback to the default or to none', () => {
  for (const files of [{}, { [DEFAULT_OVERRIDE]: OVERRIDE }]) {
    const r = bash(RESOLVE, { env: { COMPOSE_OVERRIDE_FILE: 'deploy/missing.yml' }, files });
    assert.equal(r.status, 1);
    assert.equal(r.out, '', 'nothing resolved');
    assert.match(r.err, /COMPOSE_OVERRIDE_FILE=deploy\/missing\.yml but deploy\/missing\.yml does not exist/);
    assert.match(r.err, /Not falling back/);
  }
});

test('resolver: a directory is not a file', () => {
  const r = bash(RESOLVE, { env: { COMPOSE_OVERRIDE_FILE: 'deploy' }, files: { 'deploy/x.yml': '' } });
  assert.equal(r.status, 1);
  assert.match(r.err, /does not exist/);
});

test('resolver: set but empty disables the override, the default file included', () => {
  const r = bash(RESOLVE, { env: { COMPOSE_OVERRIDE_FILE: '' }, files: { [DEFAULT_OVERRIDE]: OVERRIDE } });
  assert.equal(r.status, 0, r.err);
  assert.equal(r.out, '');
});

test('resolver: a path outside the project (absolute, ~, ..) is refused', () => {
  for (const v of ['/etc/o.yml', '~/o.yml', '../o.yml', 'a/../../o.yml']) {
    const r = bash(RESOLVE, { env: { COMPOSE_OVERRIDE_FILE: v }, files: { 'o.yml': '' } });
    assert.equal(r.status, 1, v);
    assert.match(r.err, /must be a path inside the project/, v);
  }
});

test('resolver: an environment COMPOSE_FILE with an override is refused (it would replace the file list); without override it is left alone', () => {
  const withFile = bash(RESOLVE, { env: { COMPOSE_FILE: 'x.yml' }, files: { [DEFAULT_OVERRIDE]: OVERRIDE } });
  assert.equal(withFile.status, 1);
  assert.match(withFile.err, /COMPOSE_FILE is set/);
  const without = bash(RESOLVE, { env: { COMPOSE_FILE: 'x.yml' } });
  assert.equal(without.status, 0, without.err);
  assert.equal(without.out, '');
});

test('staging: the override is copied next to the main file under its auto-load name, ../back and ../front rewritten', () => {
  const r = bash(
    'resolve_compose_override_path; mkdir ctx; stage_compose_override ctx; printf "%s|" "${STAGED_COMPOSE_OVERRIDE}"; cat ctx/docker-compose.override.yml',
    { files: { [DEFAULT_OVERRIDE]: `${OVERRIDE}    other: ../front/x\n` } },
  );
  assert.equal(r.status, 0, r.err);
  const [staged, content] = [r.out.slice(0, r.out.indexOf('|')), r.out.slice(r.out.indexOf('|') + 1)];
  assert.equal(staged, 'ctx/docker-compose.override.yml');
  assert.equal(content, stage(`${OVERRIDE}    other: ../front/x\n`));
  assert.match(content, /context: \.\/back/);
});

test('staging: without override nothing is staged and a stale file of the context is removed (never auto-loaded by accident)', () => {
  const r = bash(
    'resolve_compose_override_path; mkdir ctx; echo stale > ctx/docker-compose.override.yml; stage_compose_override ctx; '
    + 'printf "[%s]" "${STAGED_COMPOSE_OVERRIDE}"; ls ctx | wc -l',
  );
  assert.equal(r.status, 0, r.err);
  assert.match(r.out.trim(), /^\[\]\s*0$/);
});

// ---------------------------------------------------------------------------------------------------------------------------------
// run.sh -> deploy-full.sh -> deploy-versions.sh end to end on the stubs.
// ---------------------------------------------------------------------------------------------------------------------------------

// Wraps the kit's docker stub: records `<subcommand> |<files Compose loads>` for each compose call, then runs the stub.
const DOCKER_WRAPPER = `#!/usr/bin/env bash
args=("$@"); n=$#; i=0
while [ $i -lt $n ] && [ "\${args[$i]}" != compose ]; do i=$((i+1)); done
if [ $i -lt $n ]; then
  dir=""; files=""; sub=""; j=$((i+1))
  while [ $j -lt $n ]; do
    a="\${args[$j]}"
    case "$a" in
      --project-directory) dir="\${args[$((j+1))]}"; j=$((j+2)) ;;
      -f|--file) files="$files \${args[$((j+1))]}"; j=$((j+2)) ;;
      --project-name|--profile|--env-file|-p) j=$((j+2)) ;;
      -*) j=$((j+1)) ;;
      *) sub="$a"; break ;;
    esac
  done
  if [ -z "$files" ]; then
    files="$dir/docker-compose.yml"
    if [ -f "$dir/docker-compose.override.yml" ]; then files="$files $dir/docker-compose.override.yml"; fi
  fi
  echo "$sub |$files" >> "$STUB_LOG.loads"
  for f in $files; do case "$f" in */docker-compose.override.yml) cp "$f" "$STUB_LOG.override-copy" ;; esac; done
fi
exec "$(dirname "$0")/docker.real" "$@"
`;

/** A Postgres project (docker-compose.yml, external DB) whose docker stub records the compose files loaded by each call. */
function project({ env = '', files = {}, engine = 'postgres' } = {}) {
  const p = makeProject({ engine, extraBackEnv: env });
  const bin = path.join(p.root, '.stubs');
  renameSync(path.join(bin, 'docker'), path.join(bin, 'docker.real'));
  write(path.join(bin, 'docker'), DOCKER_WRAPPER, 0o755);
  writeFileSync(`${p.log}.loads`, '');
  for (const [f, c] of Object.entries(files)) write(path.join(p.root, f), c);
  p.loads = () => readFileSync(`${p.log}.loads`, 'utf8').split('\n').filter(Boolean).map((l) => {
    const [sub, rest] = l.split(' |');
    return { sub, files: rest.trim().split(/\s+/) };
  });
  p.deploy = (args, extraEnv = {}, script = 'run.sh') => p.run(args, { KEEP_BUILD_CONTEXT: '1', ...extraEnv }, script);
  return p;
}

const stagedContext = (out) => /Build context staged at (\S+)/.exec(strip(out))[1];
const isOverride = (f) => f.endsWith('/docker-compose.override.yml');
const isDirect = (line) => / (-f|--file) /.test(line);

test('deploy, no override anywhere: the command lines are what they were (no second file, nothing staged, nothing said)', () => {
  const p = project();
  try {
    const r = p.deploy(['prod', '--no-update-common']);
    assert.equal(r.status, 0, r.out);
    const loads = p.loads();
    assert.ok(loads.length >= 8, `compose calls seen: ${loads.length}`);
    for (const l of loads) assert.deepEqual(l.files.map((f) => path.basename(f)), ['docker-compose.yml'], l.sub);
    assert.ok(!p.logLines().some((l) => /docker .*compose/.test(l) && isDirect(l)), 'no compose call names a file');
    assert.ok(!existsSync(path.join(stagedContext(r.out), 'docker-compose.override.yml')));
    assert.doesNotMatch(strip(r.out), /Compose override/);
    assert.equal(readFileSync(path.join(stagedContext(r.out), 'docker-compose.yml'), 'utf8'), defaultSource);
  } finally { p.cleanup(); }
});

test('deploy, default file present: staged next to docker-compose.yml (paths rewritten) and loaded by EVERY compose call, back and front', () => {
  const p = project({ files: { [DEFAULT_OVERRIDE]: OVERRIDE } });
  try {
    const r = p.deploy(['prod', '--no-update-common']);
    assert.equal(r.status, 0, r.out);
    const ctx = stagedContext(r.out);
    assert.equal(readFileSync(path.join(ctx, 'docker-compose.override.yml'), 'utf8'), stage(OVERRIDE));
    assert.equal(readFileSync(path.join(ctx, 'docker-compose.yml'), 'utf8'), defaultSource, 'the main file is untouched');
    assert.match(strip(r.out), /Compose override scripts-local\/docker-compose\.override\.yml merged on top of scripts\/docker-compose\.yml/);
    const loads = p.loads();
    assert.ok(loads.length >= 8, `compose calls seen: ${loads.length}`);
    const subs = new Set(loads.map((l) => l.sub));
    for (const s of ['build', 'up', 'ps']) assert.ok(subs.has(s), `a ${s} call was made`);
    for (const l of loads) {
      assert.equal(l.files.length, 2, `${l.sub}: ${l.files}`);
      assert.ok(isOverride(l.files[1]) && l.files[1].startsWith(ctx), `${l.sub} loads the override of the context`);
    }
    assert.ok(!p.logLines().some((l) => /docker .*compose/.test(l) && isDirect(l)), 'no call names a file (which would disable the auto-load)');
  } finally { p.cleanup(); }
});

test('deploy, explicit COMPOSE_OVERRIDE_FILE (with ./): that file, not the default one; also from the environment', () => {
  const files = { [DEFAULT_OVERRIDE]: 'services: {}\n', 'deploy/signal.yml': OVERRIDE };
  const viaEnvFile = project({ env: 'COMPOSE_OVERRIDE_FILE=./deploy/signal.yml', files });
  const viaEnv = project({ files });
  try {
    const a = viaEnvFile.deploy(['prod', '--no-update-common', '--target=back']);
    assert.equal(a.status, 0, a.out);
    assert.equal(readFileSync(path.join(stagedContext(a.out), 'docker-compose.override.yml'), 'utf8'), stage(OVERRIDE));
    assert.match(strip(a.out), /Compose override deploy\/signal\.yml merged/);
    const b = viaEnv.deploy(['prod', '--no-update-common', '--target=back'], { COMPOSE_OVERRIDE_FILE: 'deploy/signal.yml' });
    assert.equal(b.status, 0, b.out);
    assert.equal(readFileSync(path.join(stagedContext(b.out), 'docker-compose.override.yml'), 'utf8'), stage(OVERRIDE));
    for (const l of [...viaEnvFile.loads(), ...viaEnv.loads()]) assert.ok(l.files.some(isOverride), l.sub);
  } finally { viaEnvFile.cleanup(); viaEnv.cleanup(); }
});

test('deploy, set but empty COMPOSE_OVERRIDE_FILE: no override although the default file exists', () => {
  const p = project({ env: 'COMPOSE_OVERRIDE_FILE=', files: { [DEFAULT_OVERRIDE]: OVERRIDE } });
  try {
    const r = p.deploy(['prod', '--no-update-common', '--target=back']);
    assert.equal(r.status, 0, r.out);
    assert.ok(!existsSync(path.join(stagedContext(r.out), 'docker-compose.override.yml')));
    for (const l of p.loads()) assert.ok(!l.files.some(isOverride), l.sub);
  } finally { p.cleanup(); }
});

test('explicit file missing: run.sh refuses before the library sync, nothing runs at all (prod, preprod, rollback)', () => {
  for (const args of [['prod', '--migrate'], ['preprod'], ['rollback', 'prod']]) {
    const p = project({ env: 'COMPOSE_OVERRIDE_FILE=deploy/missing.yml', files: { [DEFAULT_OVERRIDE]: OVERRIDE } });
    try {
      const r = p.run(args);
      assert.equal(r.status, 1, `${args}\n${r.out}`);
      assert.match(strip(r.out), /COMPOSE_OVERRIDE_FILE=deploy\/missing\.yml but deploy\/missing\.yml does not exist/);
      assert.equal(p.logLines().length, 0, `${args}: no command ran: ${p.logLines().join(' | ')}`);
    } finally { p.cleanup(); }
  }
});

test('explicit file missing: deploy-full.sh launched directly stops before anything is built, pushed or started; same for --rollback', () => {
  for (const args of [['--target=back'], ['--rollback', '--target=back']]) {
    const p = project({ env: 'COMPOSE_OVERRIDE_FILE=deploy/missing.yml' });
    try {
      const r = p.run(args, {}, 'deploy-full.sh');
      assert.equal(r.status, 1, r.out);
      assert.match(strip(r.out), /does not exist/);
      assert.equal(p.logLines().filter((l) => /^(docker|ssh|scp|rsync|npm|npx)\b/.test(l)).length, 0, p.logLines().join(' | '));
      assert.equal(p.loads().length, 0);
    } finally { p.cleanup(); }
  }
});

test('--harden: the override is merged on top of the hardened file too (which stays the main file)', () => {
  const p = project({ env: `COMPOSE_FILE_NAME=\n${HARDENED_VARS}`, files: { [DEFAULT_OVERRIDE]: OVERRIDE } });
  try {
    const r = p.deploy(['prod', '--harden', '--no-update-common', '--target=back']);
    assert.equal(r.status, 0, r.out);
    const ctx = stagedContext(r.out);
    assert.equal(readFileSync(path.join(ctx, 'docker-compose.yml'), 'utf8'), hardenedSource);
    assert.equal(readFileSync(path.join(ctx, 'docker-compose.override.yml'), 'utf8'), stage(OVERRIDE));
    assert.match(strip(r.out), /merged on top of scripts\/docker-compose-hardened\.yml/);
    for (const l of p.loads()) assert.ok(l.files.some(isOverride), l.sub);
  } finally { p.cleanup(); }
});

test('--harden + an explicit override that is missing: refused, nothing runs', () => {
  const p = project({ env: `COMPOSE_FILE_NAME=\nCOMPOSE_OVERRIDE_FILE=nope.yml\n${HARDENED_VARS}` });
  try {
    const r = p.run(['prod', '--harden', '--no-update-common']);
    assert.equal(r.status, 1, r.out);
    assert.match(strip(r.out), /does not exist/);
    assert.equal(p.logLines().length, 0);
  } finally { p.cleanup(); }
});

test('COMPOSE_FILE_NAME naming a project copy + the override: both staged, override loaded by every call', () => {
  const copy = readFileSync(path.join(SCRIPTS_DIR, 'docker-compose.yml'), 'utf8');
  const p = project({ env: 'COMPOSE_FILE_NAME=deploy/copy.yml', files: { 'deploy/copy.yml': copy, [DEFAULT_OVERRIDE]: OVERRIDE } });
  try {
    const r = p.deploy(['prod', '--no-update-common', '--target=back']);
    assert.equal(r.status, 0, r.out);
    const ctx = stagedContext(r.out);
    assert.equal(readFileSync(path.join(ctx, 'docker-compose.yml'), 'utf8'), stage(copy));
    assert.equal(readFileSync(path.join(ctx, 'docker-compose.override.yml'), 'utf8'), stage(OVERRIDE));
    for (const l of p.loads()) assert.ok(l.files.some(isOverride), l.sub);
  } finally { p.cleanup(); }
});

test('an environment COMPOSE_FILE with an override: refused before anything runs', () => {
  const p = project({ files: { [DEFAULT_OVERRIDE]: OVERRIDE } });
  try {
    const r = p.run(['prod', '--no-update-common'], { COMPOSE_FILE: 'x.yml' });
    assert.equal(r.status, 1, r.out);
    assert.match(strip(r.out), /COMPOSE_FILE is set/);
    assert.equal(p.logLines().length, 0);
  } finally { p.cleanup(); }
});

test('manual rollback (back and front): the rollback context carries the override, every compose call loads it', () => {
  const p = project({ files: { [DEFAULT_OVERRIDE]: OVERRIDE } });
  p.seedImage('testapp_back:latest', 'v2');
  p.seedImage('testapp_back:previous', 'v1');
  p.seedVolume(`${BACK_PROJECT}_sqlite_data`);
  p.seedImage('testapp-front-10-0-0-2-front:latest', 'f2');
  p.seedImage('testapp-front-10-0-0-2-front:previous', 'f1');
  try {
    const r = p.run(['rollback', 'prod']);
    assert.equal(r.status, 0, r.out);
    assert.match(strip(r.out), /Rollback completed/);
    const loads = p.loads();
    assert.ok(loads.some((l) => l.sub === 'up'), 'the rollback started services');
    for (const l of loads) {
      assert.ok(l.files.some(isOverride), `${l.sub} (rollback) loads the override: ${l.files}`);
    }
  } finally { p.cleanup(); }
});

test('manual rollback without override: no override file in the rollback context', () => {
  const p = project();
  p.seedImage('testapp_back:latest', 'v2');
  p.seedImage('testapp_back:previous', 'v1');
  p.seedVolume(`${BACK_PROJECT}_sqlite_data`);
  try {
    const r = p.run(['rollback', 'prod', '--target=back']);
    assert.equal(r.status, 0, r.out);
    assert.ok(p.loads().length > 0);
    for (const l of p.loads()) assert.ok(!l.files.some(isOverride), l.sub);
  } finally { p.cleanup(); }
});

test('failed deploy with automatic rollback (exit 3): the compose calls of the failed start AND of the rollback load the override', () => {
  const p = project({ files: { [DEFAULT_OVERRIDE]: OVERRIDE } });
  p.seedImage('testapp_back:latest', 'v1');
  p.seedVolume(`${BACK_PROJECT}_sqlite_data`);
  try {
    const r = p.deploy(['prod', '--no-update-common', '--target=back'], { STUB_BACK_HEALTH: 'bad' });
    assert.equal(r.status, 3, r.out);
    assert.match(strip(r.out), /Deployment failed, previous version restored/);
    const loads = p.loads();
    assert.ok(loads.filter((l) => l.sub === 'up').length >= 2, 'new start + rollback start');
    for (const l of loads) assert.ok(l.files.some(isOverride), `${l.sub}: ${l.files}`);
  } finally { p.cleanup(); }
});

// ---------------------------------------------------------------------------------------------------------------------------------
// The scripts that name their compose file themselves (migrate-db.sh `--file`, restart.sh `-f`): the override is a second file.
// ---------------------------------------------------------------------------------------------------------------------------------

/** Runs a REAL script of the template (the kit replaces migrate-db.sh by a stub in p.root/scripts) against the project. */
function realScript(p, script, args, env = {}) {
  if (!existsSync(path.join(p.root, 'realscripts'))) symlinkSync(SCRIPTS_DIR, path.join(p.root, 'realscripts'));
  const r = spawnSync('bash', [path.join(p.root, 'realscripts', script), ...args], {
    cwd: p.root, encoding: 'utf8', timeout: 120000, env: {
      PATH: `${path.join(p.root, '.stubs')}:${process.env.PATH}`, HOME: p.root, TMPDIR: p.root, STUB_LOG: p.log, STUB_STATE: p.state, ...env,
    },
  });
  return { status: r.status, out: strip(r.stdout + r.stderr) };
}

test('restart.sh: the override is a second -f right after the compose file; absent = the historical command line', () => {
  const withO = project({ files: { [DEFAULT_OVERRIDE]: OVERRIDE } });
  const without = project();
  try {
    const a = realScript(withO, 'restart.sh', ['prod']);
    assert.equal(a.status, 0, a.out);
    const calls = withO.logLines().filter((l) => /^docker .*compose .* restart /.test(l));
    assert.ok(calls.length >= 2, calls.join('\n'));
    for (const l of calls) assert.match(l, new RegExp(`compose -f scripts/docker-compose\\.yml -f ${DEFAULT_OVERRIDE.replaceAll('.', '\\.')} --project-name `), l);
    const b = realScript(without, 'restart.sh', ['prod']);
    assert.equal(b.status, 0, b.out);
    const calls2 = without.logLines().filter((l) => /^docker .*compose .* restart /.test(l));
    assert.ok(calls2.length >= 2);
    for (const l of calls2) {
      assert.match(l, /compose -f scripts\/docker-compose\.yml --project-name /, l);
      assert.doesNotMatch(l, /override/);
    }
  } finally { withO.cleanup(); without.cleanup(); }
});

test('restart.sh restarts the same containers in place, the proxy last, and never recreates them from the local env file', () => {
  const p = project();
  try {
    const r = realScript(p, 'restart.sh', ['prod']);
    assert.equal(r.status, 0, r.out);
    const calls = p.logLines().filter((l) => /^docker .*compose /.test(l)).map((l) => l.replace(/^.*--project-name \S+ /, ''));
    assert.deepEqual(calls, ['restart back back-worker', 'restart back-lb front']);
  } finally { p.cleanup(); }
});

test('restart.sh: an explicit missing override is refused before any compose call', () => {
  const p = project({ env: 'COMPOSE_OVERRIDE_FILE=missing.yml' });
  try {
    const r = realScript(p, 'restart.sh', ['prod']);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /COMPOSE_OVERRIDE_FILE=missing\.yml but missing\.yml does not exist/);
    assert.equal(p.logLines().filter((l) => /compose/.test(l)).length, 0);
  } finally { p.cleanup(); }
});

test('restart.sh --harden: the hardened file first, the override second', () => {
  const p = project({ env: `COMPOSE_FILE_NAME=\n${HARDENED_VARS}`, files: { [DEFAULT_OVERRIDE]: OVERRIDE } });
  try {
    const r = realScript(p, 'restart.sh', ['prod', '--harden']);
    assert.equal(r.status, 0, r.out);
    const up = p.logLines().find((l) => /compose .* restart back/.test(l));
    assert.match(up, new RegExp(`compose -f ${HARDENED.replaceAll('.', '\\.')} -f ${DEFAULT_OVERRIDE.replaceAll('.', '\\.')} --project-name `));
  } finally { p.cleanup(); }
});

/** A placeholder key file (migrate-db.sh requires SSH_KEY_FILE; ssh is a stub). */
function keyFile(p) {
  const f = path.join(p.root, 'fake.key');
  writeFileSync(f, 'FAKE\n', { mode: 0o600 });
  return f;
}

test('migrate-db.sh: every compose call names the staged file and the staged override as a second --file; absent = unchanged', () => {
  const withO = project({ files: { [DEFAULT_OVERRIDE]: OVERRIDE } });
  const without = project();
  try {
    const a = realScript(withO, 'migrate-db.sh', [], { KEEP_BUILD_CONTEXT: '1', SSH_KEY_FILE: keyFile(withO) });
    assert.equal(a.status, 0, a.out);
    const calls = withO.logLines().filter((l) => /^docker .*compose /.test(l) && !/COMPOSE_ENV/.test(l));
    assert.ok(calls.length >= 2, calls.join('\n'));
    for (const l of calls) assert.match(l, /--file \S+\/docker-compose\.yml --file \S+\/docker-compose\.override\.yml --project-name /, l);
    assert.equal(readFileSync(`${withO.log}.override-copy`, 'utf8'), stage(OVERRIDE), 'the staged override, rewritten');
    const b = realScript(without, 'migrate-db.sh', [], { KEEP_BUILD_CONTEXT: '1', SSH_KEY_FILE: keyFile(without) });
    assert.equal(b.status, 0, b.out);
    const calls2 = without.logLines().filter((l) => /^docker .*compose /.test(l) && !/COMPOSE_ENV/.test(l));
    assert.ok(calls2.length >= 2);
    for (const l of calls2) {
      assert.match(l, /--file \S+\/docker-compose\.yml --project-name /, l);
      assert.doesNotMatch(l, /override/);
    }
  } finally { withO.cleanup(); without.cleanup(); }
});

test('migrate-db.sh: an explicit missing override is refused before anything is staged or run', () => {
  const p = project({ env: 'COMPOSE_OVERRIDE_FILE=missing.yml' });
  try {
    const r = realScript(p, 'migrate-db.sh', []);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /does not exist/);
    assert.equal(p.logLines().filter((l) => /compose|rsync|ssh/.test(l)).length, 0, p.logLines().join('\n'));
  } finally { p.cleanup(); }
});

test('--help of run.sh and deploy-full.sh document COMPOSE_OVERRIDE_FILE', () => {
  const p = project();
  try {
    assert.match(p.run(['--help']).out, /COMPOSE_OVERRIDE_FILE/);
    assert.match(p.run(['--help'], {}, 'deploy-full.sh').out, /COMPOSE_OVERRIDE_FILE/);
  } finally { p.cleanup(); }
});

// ---------------------------------------------------------------------------------------------------------------------------------
// The contract the design rests on, checked against the real Compose CLI (config only: no daemon needed).
// ---------------------------------------------------------------------------------------------------------------------------------

const hasCompose = spawnSync('docker', ['compose', 'version'], { encoding: 'utf8' }).status === 0;

test('real Compose: with --project-directory and no -f the staged override is merged (lists appended, scalars replaced); naming -f disables it', { skip: !hasCompose && 'docker compose not available' }, () => {
  const root = mkdtempSync(path.join(tmpdir(), 'co-real-'));
  try {
    write(path.join(root, 'scripts/docker-compose.yml'), 'services:\n  back:\n    image: x\n    group_add: ["1"]\n    volumes: ["/a:/a"]\n    environment: {A: "1"}\n');
    write(path.join(root, DEFAULT_OVERRIDE), 'services:\n  back:\n    group_add: ["2"]\n    volumes: ["/b:/b"]\n    environment: {A: "2"}\n');
    const r = spawnSync('bash', ['-c', `set -euo pipefail; source "${SCRIPTS_DIR}/lib/compose-file.sh"; resolve_compose_override_path; mkdir ctx cwd; cp scripts/docker-compose.yml ctx/docker-compose.yml; stage_compose_override ctx`], { cwd: root, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const config = (extra) => spawnSync('docker', ['compose', '--project-directory', path.join(root, 'ctx'), ...extra, '--project-name', 'p', 'config', '--format', 'json'], { cwd: path.join(root, 'cwd'), encoding: 'utf8' });
    const merged = config([]);
    assert.equal(merged.status, 0, merged.stderr);
    const back = JSON.parse(merged.stdout).services.back;
    assert.deepEqual(back.group_add, ['1', '2']);
    assert.deepEqual(back.volumes.map((v) => v.source), ['/a', '/b']);
    assert.equal(back.environment.A, '2');
    const named = config(['-f', path.join(root, 'ctx/docker-compose.yml')]);
    assert.equal(named.status, 0, named.stderr);
    assert.deepEqual(JSON.parse(named.stdout).services.back.group_add, ['1'], 'a named file disables the auto-load');
    chmodSync(root, 0o755);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
