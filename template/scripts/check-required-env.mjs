/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

/**
 * Refuses to go on when a linked shared module needs an environment variable that is missing.
 *
 * A module declares what the app cannot start without in its `module.json`:
 *
 *   "requiredEnv": [{ "name": "CRYPT_DB_DERIVATION_SALT", "generate": "openssl rand -hex 32", "hint": "why it matters" }]
 *
 * (`name`: the variable, `generate`: a shell command that prints a value, `hint`: optional one-line reason.) This script reads the
 * modules a stack links (`shared-modules.json`, resolved through lib-roots.mjs, as build-package.mjs does), collects their
 * `requiredEnv`, and checks that every variable has a non-blank value in the given env file(s) or, unless `--no-process-env`, in the
 * process environment. A file that defines the variable wins over the process environment (env-cmd and `source` behave so).
 * `--no-process-env` is for a deploy: the env file is what ships to the host, the deploying shell's environment does not.
 *
 * Usage (run from anywhere, `--root` defaults to the current directory = the project root):
 *     node scripts/check-required-env.mjs back [--root <projectRoot>] [--no-process-env] <envFile...>
 *
 * Exit 0: nothing missing (or no shared-modules.json, or no module declares anything). Exit 1: a variable is missing, a message per
 * variable on stderr (name, module, generate command, file to add it to; never a value). Exit 2: usage error.
 * Called by run.sh (dev) and deploy-full.sh, before anything starts, builds or uploads.
 */

import { existsSync, readFileSync, realpathSync } from 'fs';
import path from 'path';
import process from 'process';
import { fileURLToPath } from 'url';
import { readSharedModules, resolveModule } from './lib-roots.mjs';

const STACKS = ['back', 'front'];
const NAME_RE = /^[A-Z][A-Z0-9_]*$/;

/**
 * `NAME=value` lines of a dotenv-style file: optional `export`, single or double quotes, `#` comments (a whole line, or after an
 * unquoted value). The last assignment of a name wins. No variable expansion.
 * @param {string} text
 * @returns {Map<string, string>}
 */
export function parseEnvFile(text) {
  const values = new Map();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;
    const [, name, rest] = match;
    const quoted = rest.match(/^(['"])(.*?)\1/);
    values.set(name, quoted ? quoted[2] : rest.replace(/\s+#.*$/, '').trim());
  }
  return values;
}

/**
 * The `requiredEnv` of the modules a stack links, one entry per variable name (a variable several modules need lists all of them).
 * @param {string} projectRoot
 * @param {'back'|'front'} stack
 * @returns {{ name: string, generate: string, hint: string, modules: string[] }[]}
 */
export function collectRequiredEnv(projectRoot, stack) {
  const linked = readSharedModules(projectRoot, stack);
  if (!linked) return [];
  const stackDir = path.join(projectRoot, stack);
  const byName = new Map();
  for (const id of linked) {
    const found = resolveModule(stack, stackDir, id);
    const manifestFile = found && path.join(found.dir, 'module.json');
    if (!manifestFile || !existsSync(manifestFile)) continue;
    let manifest;
    try {
      manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
    } catch (error) {
      throw new Error(`${manifestFile}: invalid JSON (${error.message})`);
    }
    for (const entry of manifest.requiredEnv ?? []) {
      if (!entry || !NAME_RE.test(entry.name ?? '') || typeof entry.generate !== 'string' || !entry.generate.trim()) {
        throw new Error(`${manifestFile}: invalid requiredEnv entry ${JSON.stringify(entry)} (expected { name, generate, hint? })`);
      }
      const known = byName.get(entry.name);
      if (known) known.modules.push(id);
      else byName.set(entry.name, { name: entry.name, generate: entry.generate, hint: entry.hint ?? '', modules: [id] });
    }
  }
  return [...byName.values()];
}

/**
 * The required variables without a non-blank value. A file that defines a name decides (even blank); else the process environment does.
 * @param {ReturnType<typeof collectRequiredEnv>} required
 * @param {Map<string, string>[]} fileValues env files, later ones win
 * @param {Record<string, string | undefined> | null} processEnv null = ignore it
 */
export function findMissing(required, fileValues, processEnv) {
  return required.filter(({ name }) => {
    let value;
    for (const values of fileValues) if (values.has(name)) value = values.get(name);
    value ??= processEnv?.[name];
    return value === undefined || value.trim() === '';
  });
}

/** The message of a refusal: per variable, its name, the modules that need it, the generate command and the file to add it to. No value. */
export function formatMissing(missing, targetFile) {
  const lines = [`[required-env] ${missing.length === 1 ? 'A variable' : `${missing.length} variables`} required by the linked modules ${missing.length === 1 ? 'is' : 'are'} missing or empty:`];
  for (const { name, generate, hint, modules } of missing) {
    lines.push('', `  ${name}   (required by module ${modules.map((m) => `"${m}"`).join(', ')})`);
    if (hint) lines.push(`    ${hint}`);
    lines.push(`    Generate a value:  ${generate}`, `    Add this line to ${targetFile}:`, `      ${name}=<value>`);
  }
  lines.push('', 'Nothing was started, built or uploaded.');
  return lines.join('\n');
}

function parseArgs(argv) {
  const opts = { stack: '', root: process.cwd(), processEnv: true, files: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--root') opts.root = path.resolve(argv[++i] ?? '');
    else if (arg === '--no-process-env') opts.processEnv = false;
    else if (arg.startsWith('--')) throw new Error(`unknown option ${arg}`);
    else if (!opts.stack) opts.stack = arg;
    else opts.files.push(arg);
  }
  if (!STACKS.includes(opts.stack)) throw new Error(`the first argument is the stack (${STACKS.join('|')})`);
  if (!opts.files.length) throw new Error('give at least one env file (the first one is the file the message tells to edit)');
  return opts;
}

/**
 * @param {string[]} argv
 * @param {{ env?: Record<string, string | undefined>, stderr?: (text: string) => void }} [io]
 * @returns {number} the exit code
 */
export function main(argv, io = {}) {
  const { env = process.env, stderr = (text) => console.error(text) } = io;
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (error) {
    stderr(`[required-env] ${error.message}\nusage: check-required-env.mjs <back|front> [--root <projectRoot>] [--no-process-env] <envFile...>`);
    return 2;
  }
  const required = collectRequiredEnv(opts.root, opts.stack);
  if (!required.length) return 0;
  const files = opts.files.map((file) => path.resolve(opts.root, file));
  const values = files.map((file) => (existsSync(file) ? parseEnvFile(readFileSync(file, 'utf8')) : new Map()));
  const missing = findMissing(required, values, opts.processEnv ? env : null);
  if (!missing.length) return 0;
  const relative = path.relative(opts.root, files[0]);
  stderr(formatMissing(missing, relative.startsWith('..') ? files[0] : relative));
  return 1;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(`[required-env] ${error.message}`);
    process.exitCode = 2;
  }
}
