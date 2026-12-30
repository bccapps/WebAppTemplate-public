/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Step 1b of update_common.sh (lib/shared-cores.sh), end to end with REAL git in throwaway repositories: a fake project mounting fake
// vx-public / vx-private twice, fake core checkouts whose package.sh writes small archives (and logs every build), the real
// vendor-core.mjs of `conversation`, stubs for the vendoring scripts of vx-private. No cargo, no network. Then run.sh on the same project,
// with a stub deploy-full.sh: what it publishes on main before a deploy of origin/main (lib/publish-main.sh).
//
// Run: node --test scripts/shared-cores.test.mjs   (needs bash, git, node, tar)

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { git, put, sandbox } from './lib/secret-scan-testkit.mjs';

const REPO = path.resolve(path.dirname(realpathSync(fileURLToPath(import.meta.url))), '../..');
const PUBLIC_FILES = [
  'template/scripts/update_common.sh', 'template/scripts/lib/git-paths.sh', 'template/scripts/lib/shared-cores.sh',
  'nest/conversation/scripts/vendor-core.mjs',
  'template/scripts/run.sh', 'template/scripts/lib/db-engine.sh', 'template/scripts/lib/env-file.sh', 'template/scripts/lib/env-file.mjs', 'template/scripts/lib/compose-file.sh', 'template/scripts/lib/publish-main.sh',
];
const NO_TOOLS = ['bash', 'git', 'tar'].some((t) => spawnSync(t, ['--version']).error) ? 'bash, git or tar not installed' : false;

/** Fake core/release/package.sh: `--stamp` like the real ones; a build logs itself (a copy, whose `.git` is a file, fills its `target`), then writes the archives named in ARCHIVES. */
const PACKAGE_SH = (name, archives) => `#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
STAMP="0.1.0+$(git log -1 --format=%h -- core)$([ -n "$(git status --porcelain -- core)" ] && echo -dirty || true)"
if [ "$1" = --stamp ]; then echo "$STAMP"; exit 0; fi
echo "${name}" >> "$BUILD_LOG"
if [ -f .git ]; then mkdir -p target && echo "by the copy" > target/built; fi
if [ -f fail-build ]; then echo "build broken" >&2; exit 1; fi
mkdir -p "$VX_CORE_DIST"
for a in ${archives}; do node "$FAKE_ARCHIVE" "$VX_CORE_DIST/$a" "$STAMP" "$(cat core/src.txt)"; done
( cd "$VX_CORE_DIST" && shasum -a 256 *.tgz > SHA256SUMS )
`;

/** Writes an archive vendor-core.mjs of `conversation` accepts (MANIFEST.json format 2): one file for the back, one for the browser. */
const FAKE_ARCHIVE = `
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const [, , out, stamp, content] = process.argv;
const dir = mkdtempSync(path.join(tmpdir(), 'fake-core-'));
const files = { VERSION: stamp + '\\n', 'facade/cjs/index.js': content, 'web/index.js': content };
for (const [rel, text] of Object.entries(files)) { mkdirSync(path.dirname(path.join(dir, 'package', rel)), { recursive: true }); writeFileSync(path.join(dir, 'package', rel), text); }
const list = Object.entries(files).map(([p, text]) => ({ sha256: createHash('sha256').update(text).digest('hex'), path: p }));
writeFileSync(path.join(dir, 'package/MANIFEST.json'), JSON.stringify({ format: 2, files: list }));
execFileSync('tar', ['czf', out, '-C', dir, 'package']);
`;

/** Stub of a vx-private vendoring script: logs its arguments, copies the stamp in both copies. */
const VENDOR_STUB = (copies) => `
import { appendFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
const lib = path.resolve(import.meta.dirname, '../../..');
const args = process.argv.slice(2);
appendFileSync(process.env.VENDOR_LOG, args.map((a) => path.basename(a)).join(' ') + '\\n');
for (const i of args.keys()) if (args[i].startsWith('--from') && !existsSync(args[i + 1])) throw new Error('missing ' + args[i + 1]);
for (const c of ${JSON.stringify(copies)}) { mkdirSync(path.join(lib, c), { recursive: true }); writeFileSync(path.join(lib, c, 'VERSION'), args[0] + '\\n'); }
`;
/** Stub of sync-access-setup-kits.mjs: stamps both kits with the kit commit of the core; refuses on \`kits/refuse\`. */
const KITS_STUB = `
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const lib = path.resolve(import.meta.dirname, '..');
const core = process.env.VX_LLM_CORE_DIR;
for (const [from, to] of [['kits/nest', 'nest/llm-client/setup'], ['kits/react', 'react/llm-client/components/setup']]) {
  const dest = path.join(lib, to);
  rmSync(dest, { recursive: true, force: true });
  if (existsSync(path.join(core, 'kits/refuse'))) throw new Error('schema range refused');
  mkdirSync(dest, { recursive: true });
  const kitCommit = execFileSync('git', ['-C', core, 'log', '-1', '--format=%h', '--', from, 'kits/CONTRACT.md'], { encoding: 'utf8' }).trim();
  writeFileSync(path.join(dest, 'UPSTREAM.json'), JSON.stringify({ kitCommit }, null, 2));
}
`;

/** Work clone + bare origin of a repository made of `files`. */
function repository(sb, name, files) {
  const work = path.join(sb.base, 'apps', name);
  for (const [rel, content] of Object.entries(files)) put(work, rel, content);
  if (files['core/release/package.sh']) chmodSync(path.join(work, 'core/release/package.sh'), 0o755);
  git(work, sb.env, 'init', '-q');
  git(work, sb.env, 'add', '-A');
  git(work, sb.env, 'commit', '-q', '-m', 'init');
  const origin = path.join(sb.base, `${name}.git`);
  git(sb.base, sb.env, 'clone', '-q', '--bare', work, origin);
  git(work, sb.env, 'remote', 'add', 'origin', origin);
  git(work, sb.env, 'fetch', '-q', 'origin');
  git(work, sb.env, 'branch', '-q', '-u', 'origin/main');
  return { work, origin };
}

const core = (sb, name, archives, extra = {}) =>
  repository(sb, name, { 'core/release/package.sh': PACKAGE_SH(name, archives), 'core/src.txt': 'one', ...extra });

/** The project `app` listing `modules`, next to the three cores. */
function setup(modules) {
  const sb = sandbox('shared-cores-');
  const fake = path.join(sb.base, 'fake-archive.mjs');
  writeFileSync(fake, FAKE_ARCHIVE);
  Object.assign(sb.env, { BUILD_LOG: path.join(sb.base, 'builds'), VENDOR_LOG: path.join(sb.base, 'vendor'), FAKE_ARCHIVE: fake, VX_CORE_SNAPSHOTS: path.join(sb.base, 'snapshots') });
  const cores = {
    conversation: core(sb, 'vx-conversation-core', 'vx-conversation-core-0.1.0-wasm.tgz'),
    llm: core(sb, 'vx-llm-core', 'vx-llm-core-0.1.0-wasm.tgz vx-llm-core-0.1.0-wasm-back.tgz', { 'kits/nest/a': '1', 'kits/react/a': '1', 'kits/CONTRACT.md': '1' }),
    voice: core(sb, 'vx-voice-engine', 'vx-voice-core-0.1.0-wasm.tgz'),
    lora: core(sb, 'vx-lora', 'vx-lora-0.1.0-js.tgz'),
  };
  const publicWork = path.join(sb.base, 'apps/vx-public');
  for (const rel of PUBLIC_FILES) { mkdirSync(path.dirname(path.join(publicWork, rel)), { recursive: true }); copyFileSync(path.join(REPO, rel), path.join(publicWork, rel)); }
  put(publicWork, 'template/scripts/deploy-full.sh', '#!/usr/bin/env bash\necho "DEPLOYED $*"\n');
  chmodSync(path.join(publicWork, 'template/scripts/deploy-full.sh'), 0o755);
  const libs = {
    'vx-public': repository(sb, 'vx-public', { 'react/conversation/index.ts': '' }),
    'vx-private': repository(sb, 'vx-private', {
      'nest/llm-client/scripts/vendor-core.mjs': VENDOR_STUB(['nest/llm-client/core/vendor', 'react/llm-client/core/vendor']),
      'nest/voice-live/scripts/vendor-core.mjs': VENDOR_STUB(['nest/voice-live/core', 'react/voice-live/core']),
      'nest/voice-live/scripts/sync-protocol.mjs': `import { appendFileSync } from 'node:fs';\nappendFileSync(process.env.VENDOR_LOG, 'protocol\\n');\n`,
      'nest/lora/scripts/vendor-core.mjs': VENDOR_STUB(['nest/lora/core', 'react/lora/core']),
      'scripts/sync-access-setup-kits.mjs': KITS_STUB,
    }),
  };
  const root = path.join(sb.base, 'apps/app');
  put(root, 'shared-modules.json', JSON.stringify({ nestcommon: ['common', ...modules], reactcommon: ['common'] }));
  let gitmodules = '';
  git(root, sb.env, 'init', '-q');
  for (const lib of Object.keys(libs)) for (const stack of ['back', 'front']) {
    mkdirSync(path.join(root, stack, '.libs'), { recursive: true });
    git(root, sb.env, 'clone', '-q', libs[lib].origin, `${stack}/.libs/${lib}`);
    gitmodules += `[submodule "${stack}/.libs/${lib}"]\n\tpath = ${stack}/.libs/${lib}\n\turl = x\n`;
  }
  put(root, '.gitmodules', gitmodules);
  spawnSync('ln', ['-s', 'vx-public/template', path.join(root, 'front/.libs/apptemplate')]);
  spawnSync('ln', ['-s', 'vx-public/template', path.join(root, 'back/.libs/apptemplate')]);
  spawnSync('ln', ['-s', 'front/.libs/apptemplate/scripts', path.join(root, 'scripts')]);
  git(root, sb.env, 'add', '-A');
  git(root, sb.env, 'commit', '-q', '-m', 'init');

  const lines = (file) => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : []);
  return {
    sb, root, cores, libs,
    run: (args = [], env = {}) => spawnSync('bash', [path.join(root, 'scripts/update_common.sh'), ...args], { cwd: root, env: { ...sb.env, ...env }, encoding: 'utf8' }),
    stamp: (c) => spawnSync(path.join(c.work, 'core/release/package.sh'), ['--stamp'], { env: sb.env, encoding: 'utf8' }).stdout.trim(),
    read: (rel) => (existsSync(path.join(root, rel)) ? readFileSync(path.join(root, rel), 'utf8').trim() : null),
    builds: () => lines(sb.env.BUILD_LOG),
    vendored: () => lines(sb.env.VENDOR_LOG),
    subject: (lib) => git(libs[lib].origin, sb.env, 'log', '-1', '--format=%s', 'main'),
    clean: (lib) => git(path.join(root, 'back/.libs', lib), sb.env, 'status', '--porcelain') === '',
    release(c, file, text) {
      put(c.work, file, text);
      git(c.work, sb.env, 'add', '-A');
      git(c.work, sb.env, 'commit', '-q', '-m', `change ${file}`);
      git(c.work, sb.env, 'push', '-q', 'origin', 'main');
    },
  };
}

/** A test with its own sandbox. */
const scenario = (name, modules, body) => test(name, { skip: NO_TOOLS }, () => {
  const app = setup(modules);
  try { body(app); } finally { app.sb.cleanup(); }
});
const passes = (r) => assert.equal(r.status, 0, r.stdout + r.stderr);

const NEST = 'nest/conversation/core';
const REACT = 'react/conversation/core';

scenario('conversation: both copies vendored, library pushed, both mounts aligned, refs bumped; nothing to do the second time', ['conversation'], (app) => {
  passes(app.run());
  const stamp = app.stamp(app.cores.conversation);
  for (const stack of ['back', 'front']) for (const copy of [NEST, REACT]) assert.equal(app.read(`${stack}/.libs/vx-public/${copy}/VERSION`), stamp);
  assert.equal(app.read(`back/.libs/vx-public/${NEST}/facade/cjs/index.js`), 'one');
  assert.equal(app.read(`back/.libs/vx-public/${NEST}/web/index.js`), null, 'the back copy skips the browser files');
  assert.equal(app.read(`front/.libs/vx-public/${REACT}/web/index.js`), 'one');
  assert.equal(app.read(`front/.libs/vx-public/${REACT}/facade/cjs/index.js`), null);
  assert.equal(app.subject('vx-public'), `chore(conversation): vendor vx-conversation-core ${stamp}`);
  assert.equal(git(app.root, app.sb.env, 'log', '-1', '--format=%s'), 'chore: bump vx-public');
  assert.equal(git(app.root, app.sb.env, 'status', '--porcelain'), '');

  const head = git(app.root, app.sb.env, 'rev-parse', 'HEAD');
  const again = app.run();
  passes(again);
  assert.match(again.stdout, /vx-conversation-core: up to date/);
  assert.deepEqual(app.builds(), ['vx-conversation-core']);
  assert.equal(git(app.root, app.sb.env, 'rev-parse', 'HEAD'), head);
});

scenario('a commit pushed on the core by someone else is fetched, then vendored', ['conversation'], (app) => {
  passes(app.run());
  app.release(app.cores.conversation, 'core/src.txt', 'two');
  git(app.cores.conversation.work, app.sb.env, 'reset', '-q', '--hard', 'HEAD~1');
  passes(app.run());
  assert.equal(app.read(`back/.libs/vx-public/${NEST}/facade/cjs/index.js`), 'two');
});

scenario('a core whose module the app does not list is not built', ['user'], (app) => {
  passes(app.run());
  assert.deepEqual(app.builds(), []);
});

scenario('--pull-only and --push-only never build a core', ['conversation', 'llm-client', 'voice-live'], (app) => {
  passes(app.run(['--pull-only']));
  passes(app.run(['--push-only']));
  assert.deepEqual(app.builds(), []);
});

const LOCAL_WORK = {
  'on a branch': (app, dir) => {
    git(dir, app.sb.env, 'checkout', '-q', '-b', 'feat/x');
    put(dir, 'core/src.txt', 'branch work');
    git(dir, app.sb.env, 'commit', '-q', '-am', 'branch work');
  },
  'with uncommitted core changes': (app, dir) => put(dir, 'core/src.txt', 'draft'),
  'with an unpushed commit': (app, dir) => {
    put(dir, 'core/src.txt', 'local');
    git(dir, app.sb.env, 'commit', '-q', '-am', 'local');
  },
};
for (const [what, spoil] of Object.entries(LOCAL_WORK)) {
  scenario(`a checkout ${what} gives the published origin/main, and is not touched`, ['conversation'], (app) => {
    const { work } = app.cores.conversation;
    const published = app.stamp(app.cores.conversation);
    put(work, '.git/info/exclude', 'node_modules/\n/target/\n');
    put(work, 'facades/node_modules/dep.js', '1');
    put(work, 'target/built', 'from the local work');
    spoil(app, work);
    const before = [git(work, app.sb.env, 'rev-parse', 'HEAD'), readFileSync(path.join(work, 'core/src.txt'), 'utf8')];
    const r = app.run();
    passes(r);
    assert.match(r.stdout, /holds local work/);
    assert.equal(app.read(`back/.libs/vx-public/${NEST}/VERSION`), published);
    assert.equal(app.read(`back/.libs/vx-public/${NEST}/facade/cjs/index.js`), 'one');
    assert.deepEqual([git(work, app.sb.env, 'rev-parse', 'HEAD'), readFileSync(path.join(work, 'core/src.txt'), 'utf8')], before);
    const snapshot = path.join(app.sb.base, 'snapshots/vx-conversation-core');
    assert.equal(readFileSync(path.join(snapshot, 'facades/node_modules/dep.js'), 'utf8'), '1', 'the dependencies are shared');
    assert.equal(existsSync(path.join(snapshot, 'target')), false, 'what a copy built is not kept');
    assert.equal(readFileSync(path.join(work, 'target/built'), 'utf8'), 'from the local work', 'the build of the checkout is its own');
    assert.equal(git(snapshot, app.sb.env, 'status', '--porcelain'), '');
    assert.match(app.run().stdout, /vx-conversation-core: up to date/);
  });
}

scenario('the snapshot follows origin/main, and its build stays under the guard found next to the checkout', ['conversation'], (app) => {
  const { work } = app.cores.conversation;
  put(app.sb.base, 'apps/AICompanion/tools/guarded_run.sh', '#!/usr/bin/env bash\necho "guard" >> "$BUILD_LOG"\nwhile [ "$1" != -- ]; do shift; done; shift; exec "$@"\n');
  chmodSync(path.join(app.sb.base, 'apps/AICompanion/tools/guarded_run.sh'), 0o755);
  put(work, 'core/draft.txt', 'draft');
  passes(app.run());
  git(work, app.sb.env, 'checkout', '-q', '-b', 'publisher');
  put(work, 'core/src.txt', 'two');
  git(work, app.sb.env, 'commit', '-q', '-m', 'two', 'core/src.txt');
  git(work, app.sb.env, 'push', '-q', 'origin', 'publisher:main');
  // A copy made before 2026-12-25 builds in the checkout's folder: the link goes, not what it leads to.
  const link = path.join(app.sb.base, 'snapshots/vx-conversation-core/target');
  put(work, 'target/built', 'by the checkout');
  symlinkSync(path.join(work, 'target'), link);
  passes(app.run());
  assert.equal(existsSync(link), false);
  assert.equal(readFileSync(path.join(work, 'target/built'), 'utf8'), 'by the checkout');
  assert.equal(app.read(`back/.libs/vx-public/${NEST}/facade/cjs/index.js`), 'two');
  assert.deepEqual(app.builds(), ['guard', 'vx-conversation-core', 'guard', 'vx-conversation-core']);
});

scenario('a checkout that cannot be fetched is left alone: warning, vendored core kept, not an error', ['conversation'], (app) => {
  git(app.cores.conversation.work, app.sb.env, 'remote', 'set-url', 'origin', '/nonexistent');
  const r = app.run();
  passes(r);
  assert.match(r.stdout, /fetch failed/);
  assert.match(r.stdout, /EXCEPT these shared cores, left as they were: vx-conversation-core /);
  assert.deepEqual(app.builds(), []);
  assert.equal(app.read(`back/.libs/vx-public/${NEST}/VERSION`), null);
});

scenario('an explicit checkout that does not exist is never replaced by a sibling', ['conversation'], (app) => {
  const r = app.run([], { VX_CONVERSATION_CORE_DIR: '/nonexistent' });
  passes(r);
  assert.match(r.stdout, /no checkout found/);
  assert.deepEqual(app.builds(), []);
});

scenario('a failed build is an error, the vendored core and the library are unchanged', ['conversation'], (app) => {
  passes(app.run());
  const before = app.stamp(app.cores.conversation);
  put(app.cores.conversation.work, 'fail-build', '');
  app.release(app.cores.conversation, 'core/src.txt', 'two');
  const r = app.run();
  assert.equal(r.status, 1);
  assert.match(r.stderr, /the vendored core is unchanged/);
  assert.equal(app.read(`back/.libs/vx-public/${NEST}/VERSION`), before);
  assert.ok(app.clean('vx-public'));
});

scenario('the memory guard wraps the build; its refusal (3) is a warning, not an error', ['conversation'], (app) => {
  const guard = path.join(app.sb.base, 'guard.sh');
  put(app.sb.base, 'guard.sh', '#!/usr/bin/env bash\necho "guard $*" >> "$BUILD_LOG"\n[ -z "${REFUSE:-}" ] || exit 3\nwhile [ "$1" != -- ]; do shift; done; shift; exec "$@"\n');
  chmodSync(guard, 0o755);
  const refused = app.run([], { VX_GUARD: guard, REFUSE: '1' });
  passes(refused);
  assert.match(refused.stdout, /memory guard refused/);
  assert.match(refused.stdout, /EXCEPT these shared cores, left as they were: vx-conversation-core /);
  assert.doesNotMatch(refused.stdout, /libraries are in sync\W*$/m);
  assert.ok(app.clean('vx-public'));
  const done = app.run([], { VX_GUARD: guard });
  passes(done);
  assert.match(done.stdout, /libraries are in sync\W/);
  assert.doesNotMatch(done.stdout, /EXCEPT/);
  assert.match(app.builds()[1], /^guard --max-rss-mb 5000 -- .*package\.sh --wasm-only$/);
  assert.equal(app.read(`back/.libs/vx-public/${NEST}/VERSION`), app.stamp(app.cores.conversation));
});

scenario('llm-client: both profiles vendored with the setup kits; a kit change alone re-syncs the kits without a build', ['llm-client'], (app) => {
  passes(app.run());
  const stamp = app.stamp(app.cores.llm);
  assert.deepEqual(app.vendored(), [`${stamp} --from vx-llm-core-0.1.0-wasm.tgz --from-back vx-llm-core-0.1.0-wasm-back.tgz`]);
  assert.equal(app.read('front/.libs/vx-private/react/llm-client/core/vendor/VERSION'), stamp);

  app.release(app.cores.llm, 'kits/react/a', '2');
  passes(app.run());
  const kit = git(app.cores.llm.work, app.sb.env, 'log', '-1', '--format=%h');
  assert.equal(JSON.parse(app.read('front/.libs/vx-private/react/llm-client/components/setup/UPSTREAM.json')).kitCommit, kit);
  assert.deepEqual(app.builds(), ['vx-llm-core']);
  passes(app.run());
  assert.equal(git(app.libs['vx-private'].origin, app.sb.env, 'rev-list', '--count', 'main'), '3');
});

scenario('llm-client: a setup kit that refuses the new core rolls everything back', ['llm-client'], (app) => {
  passes(app.run());
  const before = app.stamp(app.cores.llm);
  put(app.cores.llm.work, 'kits/refuse', '');
  app.release(app.cores.llm, 'core/src.txt', 'two');
  assert.equal(app.run().status, 1);
  assert.equal(app.read('back/.libs/vx-private/nest/llm-client/core/vendor/VERSION'), before);
  assert.ok(existsSync(path.join(app.root, 'back/.libs/vx-private/nest/llm-client/setup/UPSTREAM.json')));
  assert.ok(app.clean('vx-private'));
});

scenario('voice-live: vendored in one mount, protocol synced, next to another core of the same app', ['conversation', 'voice-live'], (app) => {
  passes(app.run());
  const stamp = app.stamp(app.cores.voice);
  assert.deepEqual(app.vendored(), [`${stamp} --from vx-voice-core-0.1.0-wasm.tgz --react voice-live`, 'protocol']);
  assert.equal(app.read('front/.libs/vx-private/react/voice-live/core/VERSION'), stamp);
  assert.deepEqual(app.builds(), ['vx-conversation-core', 'vx-voice-engine']);
  assert.equal(git(app.root, app.sb.env, 'status', '--porcelain'), '');
});

/** The app's own copy: `own/VERSION`, committed by a script that logs its calls; `own/refuse` holds the exit code of `vendor`. */
const COPIES_SH = `#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
echo "$1 $2 $3 $(basename "$4") $(ls "\${5:-/nonexistent}" 2>/dev/null | tr '\\n' ' ')" >> "$VENDOR_LOG"
[ "$2" = llm-client ] || exit 0
if [ "$1" = check ]; then [ "$(cat own/VERSION)" = "$3" ]; exit; fi
if [ -f own/refuse ]; then exit "$(cat own/refuse)"; fi
echo "$3" > own/VERSION
git commit -q -m "chore: own copy $3" -- own/VERSION
`;
function withOwnCopy(app) {
  put(app.root, 'scripts-local/shared-core-copies.sh', COPIES_SH);
  chmodSync(path.join(app.root, 'scripts-local/shared-core-copies.sh'), 0o755);
  put(app.root, 'own/VERSION', 'old');
  git(app.root, app.sb.env, 'add', '-A');
  git(app.root, app.sb.env, 'commit', '-q', '-m', 'own copy');
}

scenario("an app's own copy follows from the same build, also when the library is already current", ['conversation', 'llm-client'], (app) => {
  withOwnCopy(app);
  passes(app.run());
  const stamp = app.stamp(app.cores.llm);
  assert.equal(app.read('own/VERSION'), stamp);
  assert.ok(app.vendored().includes(`vendor llm-client ${stamp} vx-llm-core SHA256SUMS vx-llm-core-0.1.0-wasm-back.tgz vx-llm-core-0.1.0-wasm.tgz `));
  assert.deepEqual(app.builds(), ['vx-conversation-core', 'vx-llm-core']);
  assert.equal(git(app.root, app.sb.env, 'status', '--porcelain'), '');

  put(app.root, 'own/VERSION', 'old');
  git(app.root, app.sb.env, 'commit', '-q', '-am', 'stale again');
  const published = git(app.libs['vx-private'].origin, app.sb.env, 'rev-parse', 'main');
  passes(app.run());
  assert.equal(app.read('own/VERSION'), stamp);
  assert.equal(app.builds().length, 3);
  assert.equal(git(app.libs['vx-private'].origin, app.sb.env, 'rev-parse', 'main'), published, 'the library is not republished');
  assert.match(app.run().stdout, /vx-llm-core: up to date/);
});

for (const [code, status, message] of [['3', 0, /postponed/], ['1', 1, /own copies could not be updated/]]) {
  scenario(`an app's own copy that answers ${code}: the library is published all the same, exit ${status}`, ['llm-client'], (app) => {
    withOwnCopy(app);
    put(app.root, 'own/refuse', code);
    const r = app.run();
    assert.equal(r.status, status, r.stdout + r.stderr);
    assert.match(r.stdout + r.stderr, message);
    assert.equal(app.read('front/.libs/vx-private/react/llm-client/core/vendor/VERSION'), app.stamp(app.cores.llm));
  });
}

scenario('lora: a core repository without a remote is taken from its local main, never from a branch', ['lora'], (app) => {
  const { work } = app.cores.lora;
  git(work, app.sb.env, 'remote', 'remove', 'origin');
  passes(app.run());
  const stamp = app.stamp(app.cores.lora);
  assert.deepEqual(app.vendored(), [`${stamp} --from vx-lora-0.1.0-js.tgz`]);
  assert.equal(app.read('front/.libs/vx-private/react/lora/core/VERSION'), stamp);

  git(work, app.sb.env, 'checkout', '-q', '-b', 'feat/x');
  put(work, 'core/src.txt', 'two');
  git(work, app.sb.env, 'commit', '-q', '-am', 'branch work');
  passes(app.run());
  assert.equal(app.read('front/.libs/vx-private/react/lora/core/VERSION'), stamp);
});

/** Runs a command in a terminal of its own, what is typed in it coming from stdin. */
const TERMINAL = 'import os, pty, sys; sys.exit(os.waitstatus_to_exitcode(pty.spawn(sys.argv[1:])))';

/** The project on `dev`, published once on origin/dev and origin/main; `deploy` runs `run.sh preprod`, in a terminal when `typed` is given. */
function published(app, env = 'DEPLOY_FROM_MAIN=true\n') {
  const origin = path.join(app.sb.base, 'app.git');
  put(app.root, '.gitignore', '.env*\n');
  put(app.root, 'back/.env.preprod', env);
  put(app.root, 'front/.env', '');
  const run = (...args) => git(app.root, app.sb.env, ...args);
  run('checkout', '-q', '-b', 'dev');
  run('add', '-A');
  run('commit', '-q', '-m', 'ignore');
  run('clone', '-q', '--bare', app.root, origin);
  run('remote', 'add', 'origin', origin);
  run('push', '-q', 'origin', 'dev', 'dev:main');
  return {
    head: () => run('rev-parse', 'dev'),
    server: (branch) => git(origin, app.sb.env, 'rev-parse', branch),
    work: (subject) => run('commit', '-q', '--allow-empty', '-m', subject),
    /** Another clone pushes an empty commit on `branch`. */
    elsewhere(branch) {
      const other = path.join(app.sb.base, `other-${branch}`);
      git(app.sb.base, app.sb.env, 'clone', '-q', '-b', branch, origin, other);
      git(other, app.sb.env, 'commit', '-q', '--allow-empty', '-m', `elsewhere on ${branch}`);
      git(other, app.sb.env, 'push', '-q', 'origin', branch);
    },
    deploy(typed) {
      const command = ['bash', path.join(app.root, 'scripts/run.sh'), 'preprod'];
      const [bin, ...args] = typed === undefined ? command : ['python3', '-c', TERMINAL, ...command];
      const r = spawnSync(bin, args, { cwd: app.root, env: app.sb.env, encoding: 'utf8', input: typed });
      return { status: r.status, out: r.stdout + r.stderr, deployed: /^DEPLOYED/m.test(r.stdout) };
    },
  };
}
const outcome = (r, status, deployed) => assert.deepEqual([r.status, r.deployed], [status, deployed], r.out);

scenario('deploy of main: what the sync commits is published on dev and main, then deployed, for a core, the own copy of the app and a plain library commit', ['llm-client'], (app) => {
  withOwnCopy(app);
  const { deploy, head, server } = published(app);
  const before = server('main');
  outcome(deploy(), 0, true);
  assert.notEqual(server('main'), before);
  assert.deepEqual([server('main'), server('dev')], [head(), head()]);
  assert.equal(git(path.join(app.sb.base, 'app.git'), app.sb.env, 'show', 'main:own/VERSION'), app.stamp(app.cores.llm));

  app.release(app.libs['vx-public'], 'react/other.ts', 'x');
  outcome(deploy(), 0, true);
  assert.deepEqual([server('main'), git(app.root, app.sb.env, 'log', '-1', '--format=%s')], [head(), 'chore: bump vx-public']);

  const same = deploy();
  outcome(same, 0, true);
  assert.doesNotMatch(same.out, /publishing/i, 'nothing to publish, nothing said');
});

scenario('deploy of main with other work on dev: asked for when main lacks a core, published on a yes only, never without a terminal', ['conversation'], (app) => {
  const { deploy, head, server, work } = published(app);
  const main = server('main');
  work('feat: unfinished');
  const unattended = deploy();
  outcome(unattended, 1, false);
  assert.ok(unattended.out.includes(`vx-conversation-core: origin/main has none, dev has ${app.stamp(app.cores.conversation)}`), unattended.out);
  for (const said of [/feat: unfinished/, /chore: bump vx-public/, /git push origin dev dev:main/]) assert.match(unattended.out, said);
  const refused = deploy('n\n');
  outcome(refused, 1, false);
  assert.match(refused.out, /Publish dev on main and go on with the deploy\?/);
  assert.equal(server('main'), main);
  outcome(deploy('y\n'), 0, true);
  assert.deepEqual([server('main'), server('dev')], [head(), head()]);

  // No core is missing any more: work in progress on dev is no reason to ask, nor to publish.
  work('feat: next');
  const silent = deploy('');
  outcome(silent, 0, true);
  assert.doesNotMatch(silent.out, /Publish|feat: next/);
  assert.notEqual(server('main'), head());
});

scenario('deploy of main: a commit another session makes on dev during the sync is not published', ['conversation'], (app) => {
  put(app.root, 'scripts-local/shared-core-copies.sh', '#!/usr/bin/env bash\n[ "$1" = vendor ] || exit 1\nenv -u GIT_REFLOG_ACTION git commit -q --allow-empty -m "feat: another session"\n');
  chmodSync(path.join(app.root, 'scripts-local/shared-core-copies.sh'), 0o755);
  const { deploy, server } = published(app);
  const main = server('main');
  const stopped = deploy();
  outcome(stopped, 1, false);
  assert.match(stopped.out, /feat: another session/);
  assert.equal(server('main'), main);
});

scenario('a deploy of the working copy publishes nothing; a main or a dev that moved on the server is never overwritten', ['conversation'], (app) => {
  const { deploy, server, elsewhere } = published(app, 'DEPLOY_FROM_MAIN=false\n');
  const main = server('main');
  outcome(deploy(), 0, true);
  assert.equal(server('main'), main);

  put(app.root, 'back/.env.preprod', 'DEPLOY_FROM_MAIN=true\n');
  elsewhere('dev');
  const dev = server('dev');
  const rejected = deploy();
  outcome(rejected, 1, false);
  assert.match(rejected.out, /could not be published on main/);
  assert.deepEqual([server('main'), server('dev')], [main, dev], 'both branches or none');

  elsewhere('main');
  const moved = server('main');
  const stopped = deploy();
  outcome(stopped, 1, false);
  assert.match(stopped.out, /Merge dev into main and push main/);
  assert.equal(server('main'), moved);
});
