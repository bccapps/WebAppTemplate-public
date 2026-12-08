/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// PRE_DEPLOY_HOOK of deploy-full.sh (default ./scripts-local/pre-deploy.sh): a project-owned executable run once, before anything is built, uploaded or
// resolved; a failure stops the deploy; it may hand variables to the rest of the deploy through $PRE_DEPLOY_ENV_FILE (proved by the VOICE_ENGINE_VERSION=main
// test below); absent = nothing changes.
// Also VOICE_ENGINE_VERSION=main: no release resolved, no credential asked, image built from the project's compose override (refused without one).
// Offline: the stub binaries of deploy-test-kit.mjs. Run: node --test scripts/pre-deploy-hook.test.mjs   (needs bash and python3)

import assert from 'node:assert/strict';
import { existsSync, renameSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { makeProject, write } from './deploy-test-kit.mjs';

const strip = (s) => s.replace(/\x1b\[[0-9;]*m/g, '');
const HOOK = 'scripts-local/pre-deploy.sh';
const deploy = (p, env = {}, args = ['prod', '--no-update-common', '--target=back']) => p.run(args, env);
const firstBuild = (p) => p.logLines().findIndex((l) => /^docker .*compose .* build /.test(l));
const hookLines = (p) => p.logLines().filter((l) => l.startsWith('HOOK '));
const hook = (p, body) => write(path.join(p.root, HOOK), `#!/usr/bin/env bash\n${body}\n`, 0o755);

test('no hook file: the deploy is unchanged and no hook is mentioned', () => {
  const p = makeProject();
  try {
    const r = deploy(p);
    assert.equal(r.status, 0, r.out);
    assert.ok(!/Pre-deploy hook/.test(strip(r.out)));
  } finally { p.cleanup(); }
});

test('the default hook runs once, with the project root as working directory and DEPLOY_TARGET, before any build', () => {
  const p = makeProject();
  try {
    hook(p, 'echo "HOOK target=$DEPLOY_TARGET cwd=$(basename "$(pwd)")" >> "$STUB_LOG"');
    const r = deploy(p);
    assert.equal(r.status, 0, r.out);
    assert.match(strip(r.out), /Pre-deploy hook \.\/scripts-local\/pre-deploy\.sh/);
    assert.deepEqual(hookLines(p), [`HOOK target=back cwd=${path.basename(p.root)}`]);
    const lines = p.logLines();
    assert.ok(lines.findIndex((l) => l.startsWith('HOOK ')) < firstBuild(p), 'the hook runs before the first build');
  } finally { p.cleanup(); }
});

test('a failing hook stops the deploy before anything is built, with its message', () => {
  const p = makeProject();
  try {
    hook(p, 'echo "HOOK ran" >> "$STUB_LOG"; echo "core X is stale" >&2; exit 7');
    const r = deploy(p);
    assert.equal(r.status, 1, r.out);
    assert.match(strip(r.out), /core X is stale/);
    assert.match(strip(r.out), /Pre-deploy hook \.\/scripts-local\/pre-deploy\.sh failed — deploy stopped before anything was built/);
    assert.equal(firstBuild(p), -1, 'nothing built');
  } finally { p.cleanup(); }
});

test('a non-executable default hook is ignored; an explicit one that is missing stops the deploy; PRE_DEPLOY_HOOK= (empty) disables it', () => {
  const p = makeProject();
  try {
    write(path.join(p.root, HOOK), '#!/usr/bin/env bash\nexit 9\n', 0o644);
    assert.equal(deploy(p).status, 0, 'default but not executable: no-op');
  } finally { p.cleanup(); }
  const q = makeProject({ extraBackEnv: 'PRE_DEPLOY_HOOK=./nope.sh' });
  try {
    const r = deploy(q);
    assert.equal(r.status, 1, r.out);
    assert.match(strip(r.out), /PRE_DEPLOY_HOOK='\.\/nope\.sh' is not an executable file/);
    assert.equal(firstBuild(q), -1);
  } finally { q.cleanup(); }
  const e = makeProject({ extraBackEnv: 'PRE_DEPLOY_HOOK=' });
  try {
    hook(e, 'exit 9');
    assert.equal(deploy(e).status, 0, 'explicitly empty: no hook');
  } finally { e.cleanup(); }
});

test('the hook is not run for a rollback', () => {
  const p = makeProject();
  try {
    hook(p, 'echo "HOOK ran" >> "$STUB_LOG"');
    deploy(p, {}, ['prod', '--no-update-common', '--target=back']);
    const before = hookLines(p).length;
    deploy(p, {}, ['rollback', 'prod']);
    assert.equal(hookLines(p).length, before, 'no new hook run on rollback');
  } finally { p.cleanup(); }
});

test('a line of PRE_DEPLOY_ENV_FILE that is not a plain NAME=value is refused (no command substitution), before anything is built', () => {
  const q = makeProject();
  try {
    hook(q, "echo 'X=$(touch /tmp/pre-deploy-pwned)' >> \"$PRE_DEPLOY_ENV_FILE\"");
    const r = deploy(q);
    assert.equal(r.status, 1, r.out);
    assert.match(strip(r.out), /invalid line in PRE_DEPLOY_ENV_FILE/);
    assert.equal(firstBuild(q), -1);
    assert.ok(!existsSync('/tmp/pre-deploy-pwned'));
  } finally { q.cleanup(); }
});

// ── VOICE_ENGINE_VERSION=main ──
const ENGINE_ENV = 'VOICE_ENGINE=on\nVOICE_ENGINE_TOKEN=FAKEshared-engine-secret\n';
const GIT_NO_CREDENTIAL = (real) => `#!/usr/bin/env bash
case "$*" in *"credential fill"*) echo "git $*" >> "$STUB_LOG"; cat > /dev/null; exit 0 ;; esac
exec "${real}" "$@"
`;
const DOCKER_LOG_VOICE = (real) => `#!/usr/bin/env bash
case "$*" in *" build "*voice-engine*) echo "voice-build version=\${VOICE_ENGINE_VERSION:-<unset>} secret=$([ -n "\${VOICE_ENGINE_RELEASE_TOKEN:-}" ] && echo set)" >> "$STUB_LOG" ;; esac
exec "${real}" "$@"
`;
function mainProject(extra, { override = true } = {}) {
  const p = makeProject({ extraBackEnv: `${ENGINE_ENV}${extra}` });
  p.seedImage('testapp_back:latest', 'v1');
  p.seedVolume('testapp_sqlite_data');
  const bin = path.join(p.root, '.stubs');
  for (const [name, wrap] of [['git', GIT_NO_CREDENTIAL], ['docker', DOCKER_LOG_VOICE]]) {
    renameSync(path.join(bin, name), path.join(bin, `${name}.real`));
    write(path.join(bin, name), wrap(path.join(bin, `${name}.real`)), 0o755);
  }
  if (override) write(path.join(p.root, 'scripts-local/docker-compose.override.yml'), 'services:\n  voice-engine:\n    build:\n      context: /somewhere\n');
  return p;
}
const voiceBuilds = (p) => p.logLines().filter((l) => /^voice-build /.test(l));

test('VOICE_ENGINE_VERSION=main: no release resolved, no git credential asked, the image is built with the project override', () => {
  const p = mainProject('VOICE_ENGINE_VERSION=main\n');
  try {
    const r = deploy(p);
    assert.equal(r.status, 0, r.out);
    assert.match(strip(r.out), /VOICE_ENGINE_VERSION=main — image built from the project's own build context/);
    assert.equal(p.logLines().filter((l) => /api\.github\.com|credential fill/.test(l)).length, 0, 'no GitHub call, no credential');
    assert.deepEqual(voiceBuilds(p), ['voice-build version=main secret=set']);
    assert.match(strip(r.out), /Compose override scripts-local\/docker-compose\.override\.yml merged/);
  } finally { p.cleanup(); }
});

test('VOICE_ENGINE_VERSION=main set by the pre-deploy hook behaves the same (nothing to put in the env files)', () => {
  const p = mainProject('');
  try {
    hook(p, 'echo "VOICE_ENGINE_VERSION=main" >> "$PRE_DEPLOY_ENV_FILE"');
    const r = deploy(p);
    assert.equal(r.status, 0, r.out);
    assert.deepEqual(voiceBuilds(p), ['voice-build version=main secret=set']);
  } finally { p.cleanup(); }
});

test('VOICE_ENGINE_VERSION=main without a project compose override is refused before anything is built', () => {
  const p = mainProject('VOICE_ENGINE_VERSION=main\n', { override: false });
  try {
    const r = deploy(p);
    assert.equal(r.status, 1, r.out);
    assert.match(strip(r.out), /VOICE_ENGINE_VERSION=main needs a project compose override/);
    assert.equal(firstBuild(p), -1);
  } finally { p.cleanup(); }
});
