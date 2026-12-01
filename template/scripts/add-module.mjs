#!/usr/bin/env node
/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

/**
 * Add (or remove) shared modules in an existing project. Same engine as create-project.mjs:
 * no code file is modified (wiring goes through the modules' plugins).
 *
 *   node scripts/add-module.mjs <id>...             add modules (+ the closure of their `requires`)
 *   node scripts/add-module.mjs                     interactive: pick from the catalog
 *   node scripts/add-module.mjs --remove <id>...    unlink modules (refused if a linked module needs one)
 *   Options: --root <dir> (default: current directory), --no-install, --yes (defaults, no question),
 *            --answer <questionId>=<value> (repeatable), --dry-run
 *
 * It updates shared-modules.json and project.config.json, regenerates back/.env.example and
 * front/.env.example (generated files, see renderEnvExample), appends the new variables to the .env.dev files and
 * the seeded values to back/src/config/defaultConfig.ts, then re-runs link-shared and build-package.
 *
 * It only touches what belongs to the modules added: project.config.json keeps its own content (the explicit `modules`
 * list, the answers already stored, no `desktop` key added; only the answers of the questions the new modules make
 * applicable are stored), the .env.dev files receive only the variables the new modules declare (never the variables of
 * the modules already linked, never a value that is already set), defaultConfig.ts receives only the entries the new
 * modules bring. A removal appends nothing anywhere.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  BASE_MODULES, applicableQuestions, applyEnvValues, buildConfigEntries, buildEnvFromAnswers, dependentsOf, effectModules,
  envExampleBody, linkedIds, loadCatalog, normalizeAnswers, renderEnvExample, resolveModules, validateAnswers,
  withQuestionDefaults,
} from './lib/project-engine.mjs';
import { Prompter, askModuleQuestions, csv, selectFunctionalModules } from './lib/wizard.mjs';

const log = {
  info: (m) => console.log(`\x1b[1;34m==>\x1b[0m ${m}`),
  ok: (m) => console.log(`\x1b[1;32m✓\x1b[0m  ${m}`),
  warn: (m) => console.warn(`\x1b[1;33m⚠\x1b[0m  ${m}`),
  err: (m) => console.error(`\x1b[1;31m✖\x1b[0m  ${m}`),
};

export function parseArgs(argv) {
  const opts = { ids: [], answer: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) opts.ids.push(arg);
    else if (['remove', 'no-install', 'yes', 'dry-run'].includes(arg.slice(2))) opts[arg.slice(2)] = true;
    else if (arg === '--answer') opts.answer.push(argv[++i]);
    else if (arg === '--root') opts.root = argv[++i];
    else throw new Error(`unknown option ${arg}`);
  }
  return opts;
}

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

/** Insert missing `defaultConfigEntries` items into the project's defaultConfig.ts. */
export function addConfigEntries(source, entries) {
  const re = /(export const defaultConfigEntries: DefaultConfigEntry\[\] = \[)([\s\S]*?)(\n?\];)/;
  const m = source.match(re);
  if (!m) return { source, added: [] };
  const q = (s) => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  const added = entries.filter((e) => !new RegExp(`name:\\s*['"]${e.name}['"]`).test(m[2]));
  if (!added.length) return { source, added };
  const lines = added.map((e) => `  { name: ${q(e.name)}, value: ${q(e.value)}${e.description ? `, description: ${q(e.description)}` : ''} },`);
  const body = m[2].replace(/\s*$/, '');
  return { source: source.replace(re, () => `${m[1]}${body}\n${lines.join('\n')}${m[3].startsWith('\n') ? m[3] : `\n${m[3]}`}`), added };
}

/** Lines `NAME=` / `# NAME=` of `example` whose variable is not declared in `dev`. */
export function missingEnvLines(example, dev) {
  const declared = new Set([...dev.matchAll(/^#?\s*([A-Z][A-Z0-9_]*)=/gm)].map((m) => m[1]));
  const out = [];
  for (const line of example.split('\n')) {
    const m = line.match(/^#?\s*([A-Z][A-Z0-9_]*)=/);
    if (m && !declared.has(m[1])) {
      declared.add(m[1]);
      out.push(line);
    }
  }
  return out;
}

/** Config entries `after` brings that `before` did not already have (same name and value): what the added modules seed. */
export function addedConfigEntries(catalog, before, after) {
  const known = new Set(buildConfigEntries(catalog, before.answers, before.ids).map((e) => `${e.name}\0${e.value}`));
  return buildConfigEntries(catalog, after.answers, after.ids).filter((e) => !known.has(`${e.name}\0${e.value}`));
}

/** Env values (per stack) given by the answers of `after` that `before` did not give: what the added modules set. */
export function addedEnvValues(catalog, before, after) {
  const was = buildEnvFromAnswers(catalog, before.answers, before.ids);
  const now = buildEnvFromAnswers(catalog, after.answers, after.ids);
  const out = { back: {}, front: {} };
  for (const stack of Object.keys(out)) {
    for (const [name, value] of Object.entries(now[stack])) if (was[stack][name] !== value) out[stack][name] = value;
  }
  return out;
}

/** Ids of the questions applicable with `after` and not with `before`. */
export function addedQuestionIds(catalog, before, after) {
  const was = new Set(applicableQuestions(catalog, before.answers, before.ids).map((q) => q.id));
  return applicableQuestions(catalog, after.answers, after.ids).map((q) => q.id).filter((id) => !was.has(id));
}

/**
 * Resolution after adding modules: the closure of `requires`, plus the modules the NEW questions (those the added modules
 * make applicable) bring through their effects. The effects of the questions already applicable are not replayed: the
 * links of the app are the truth (an unanswered `infra` question must not link `infra` behind the user's back).
 */
export function resolveAdded(catalog, before, answers, selected) {
  let current = selected;
  let resolved = resolveModules(catalog, current);
  for (let pass = 0; pass < 4; pass++) {
    const only = new Set(addedQuestionIds(catalog, before, { answers, ids: resolved.ids }));
    const extra = effectModules(catalog, answers, resolved.ids, only).filter((m) => !current.includes(m) && !resolved.ids.includes(m));
    if (!extra.length) break;
    current = [...current, ...extra];
    resolved = resolveModules(catalog, current);
  }
  return { selected: current, ...resolved };
}

const isFunctional = (id) => !BASE_MODULES.includes(id) && id !== 'user';

/**
 * New content of project.config.json: the file as it is, with the explicit `modules` list, `multiUser` (only when it
 * changes), `resolved`, and (when adding) the answers of the new questions. Nothing else is rewritten or added.
 */
export function nextProjectConfig(raw, { ids, remove, multiUser, resolved, questions }) {
  const modules = remove
    ? (raw.modules ?? []).filter((id) => !ids.includes(id))
    : [...new Set([...(raw.modules ?? []), ...ids.filter(isFunctional)])];
  const next = { ...raw, modules };
  if (multiUser !== Boolean(raw.multiUser)) next.multiUser = multiUser;
  if (Object.keys(questions).length) next.questions = { ...(raw.questions ?? {}), ...questions };
  return { ...next, resolved };
}

function sh(cmd, args, cwd) {
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed (exit ${r.status})`);
}

/** Input of the `<stack>/.env.example` generation for a module resolution, or null without a template example. */
function envInput(root, stack, resolved, catalog) {
  const source = path.join(root, stack, '.libs', 'apptemplate', stack, '.env.example');
  if (!existsSync(source)) return null;
  const localFile = path.join(root, stack, '.env.example.local');
  return {
    template: readFileSync(source, 'utf8'), catalog, resolved, stack,
    local: existsSync(localFile) ? readFileSync(localFile, 'utf8') : '',
  };
}

/** Regenerate `<stack>/.env.example` (generated file, as build-package.mjs does); returns its body for `.env.dev`. */
function regenerateEnv(root, stack, resolved, catalog) {
  const input = envInput(root, stack, resolved, catalog);
  if (!input) return null;
  const file = path.join(root, stack, '.env.example');
  if (lstatSafe(file)?.isSymbolicLink()) unlinkSync(file);
  writeFileSync(file, renderEnvExample(input));
  return envExampleBody(input);
}

const lstatSafe = (file) => {
  try {
    return lstatSync(file);
  } catch {
    return null;
  }
};

/**
 * Append to `.env.dev` the variables `example` declares and `previous` (the example before the change) did not, when
 * `.env.dev` lacks them, then set `values` only for variables not already set there. Nothing else is read or changed.
 */
export function updateEnvText(text, example, previous, values) {
  let out = text;
  const missing = missingEnvLines(example, `${previous}\n${text}`);
  if (missing.length) out = `${out.replace(/\n*$/, '\n')}\n# --- added by add-module ---\n${missing.join('\n')}\n`;
  const unset = Object.fromEntries(Object.entries(values).filter(([name]) => !new RegExp(`^${name}=`, 'm').test(out)));
  return applyEnvValues(out, unset);
}

function updateEnvDev(root, stack, { example, previous }, values) {
  const dev = path.join(root, stack, '.env.dev');
  if (!existsSync(dev) || example === null) return;
  const text = readFileSync(dev, 'utf8');
  const next = updateEnvText(text, example, previous ?? example, values);
  if (next !== text) writeFileSync(dev, next);
}

export async function main(argv) {
  const opts = parseArgs(argv);
  const root = path.resolve(opts.root ?? process.cwd());
  const configFile = path.join(root, 'project.config.json');
  const sharedFile = path.join(root, 'shared-modules.json');
  if (!existsSync(configFile) || !existsSync(sharedFile)) {
    throw new Error(`${root} is not a project created by create-project (project.config.json / shared-modules.json missing)`);
  }
  const answers = normalizeAnswers(readJson(configFile));
  const shared = readJson(sharedFile);
  const pub = path.join(root, 'back', '.libs', 'vx-public');
  const priv = path.join(root, 'back', '.libs', 'vx-private');
  answers.privateAccess = existsSync(priv);
  const catalog = loadCatalog({ public: pub, private: answers.privateAccess ? priv : null });
  const linked = linkedIds(shared);
  const prompter = new Prompter(!opts.yes && opts.ids.length === 0);

  let ids = opts.ids;
  if (!ids.length && !opts.yes) {
    ids = await selectFunctionalModules(prompter, catalog, { ...answers, modules: [] });
    ids = ids.filter((id) => !linked.includes(id));
  }
  prompter.close();
  if (!ids.length) {
    log.warn('No module selected.');
    return 0;
  }

  const nextSelected = opts.remove ? removeSelection(catalog, linked, ids) : [...new Set([...linked, ...ids])];
  const answersOf = (selected) => ({ ...answers, modules: selected.filter(isFunctional), multiUser: selected.includes('user') });
  const nextAnswers = answersOf(nextSelected);
  const resolved = resolveModules(catalog, nextSelected);
  const overrides = {};
  if (opts.remove) {
    // a closure that re-adds a removed module means another linked module needs it
    const back = ids.filter((id) => resolved.ids.includes(id));
    if (back.length) throw new Error(`cannot remove ${back.join(', ')}: still required by ${back.map((id) => dependentsOf(catalog, id, resolved.ids).join('/')).join(', ')}`);
  } else {
    const full = withQuestionDefaults(catalog, nextAnswers);
    for (const pair of opts.answer) {
      const [id, ...rest] = pair.split('=');
      const raw = rest.join('=');
      overrides[id] = /^(true|false)$/.test(raw) ? raw === 'true' : raw.includes(',') ? csv(raw) : raw;
    }
    Object.assign(nextAnswers, { questions: { ...full.questions, ...overrides } });
  }
  const errors = [...resolved.errors, ...validateAnswers({ ...nextAnswers, projectName: answers.projectName, contactEmail: answers.contactEmail }, catalog)];
  if (errors.length) {
    errors.forEach(log.err);
    return 2;
  }

  const before = { answers: withQuestionDefaults(catalog, answersOf(linked)), ids: linked };
  const projectResolved = opts.remove ? resolved : resolveAdded(catalog, before, nextAnswers, nextSelected);
  if (!opts.remove) {
    // defaults for the questions of the modules the effects linked, the explicit answers kept
    const filled = withQuestionDefaults(catalog, { ...answersOf(projectResolved.selected), questions: nextAnswers.questions });
    nextAnswers.questions = { ...filled.questions, ...overrides };
  }
  const added = projectResolved.ids.filter((id) => !linked.includes(id));
  const removed = linked.filter((id) => !projectResolved.ids.includes(id));
  log.info(`Back:  ${projectResolved.perStack.nest.join(', ')}\n         Front: ${projectResolved.perStack.react.join(', ')}`);
  if (added.length) log.info(`Linking: ${added.join(', ')}`);
  if (removed.length) log.info(`Unlinking: ${removed.join(', ')}`);
  if (opts['dry-run']) return 0;

  const after = { answers: nextAnswers, ids: projectResolved.ids };
  const newQuestions = opts.remove ? {} : Object.fromEntries(addedQuestionIds(catalog, before, after).map((id) => [id, nextAnswers.questions[id]]));
  writeFileSync(sharedFile, `${JSON.stringify({ ...shared, nestcommon: projectResolved.perStack.nest, reactcommon: projectResolved.perStack.react }, null, 2)}\n`);
  writeFileSync(configFile, `${JSON.stringify(nextProjectConfig(readJson(configFile), {
    ids, remove: opts.remove, multiUser: nextAnswers.multiUser, resolved: projectResolved.perStack, questions: { ...newQuestions, ...overrides },
  }), null, 2)}\n`);

  const previous = resolveModules(catalog, linked);
  const values = opts.remove ? { back: {}, front: {} } : addedEnvValues(catalog, before, after);
  for (const stack of ['back', 'front']) {
    const input = envInput(root, stack, previous, catalog);
    updateEnvDev(root, stack, { example: regenerateEnv(root, stack, projectResolved, catalog), previous: input ? envExampleBody(input) : null }, values[stack]);
  }

  const defaults = path.join(root, 'back', 'src', 'config', 'defaultConfig.ts');
  if (existsSync(defaults) && !opts.remove) {
    const result = addConfigEntries(readFileSync(defaults, 'utf8'), addedConfigEntries(catalog, before, after));
    if (result.added.length) {
      writeFileSync(defaults, result.source);
      log.ok(`defaultConfig.ts: seeded ${result.added.map((e) => e.name).join(', ')}`);
    }
  }

  for (const stack of ['back', 'front']) {
    const cwd = path.join(root, stack);
    sh('node', ['.libs/apptemplate/scripts/build-package.mjs', stack], cwd);
    sh('node', ['.libs/apptemplate/scripts/link-shared.mjs', stack], cwd);
    if (!opts['no-install'] && existsSync(path.join(cwd, 'node_modules'))) sh('npm', ['install'], cwd);
  }
  log.ok(`${opts.remove ? 'Removed' : 'Added'}: ${(opts.remove ? removed : added).join(', ') || 'nothing to change'}`);
  return 0;
}

/** Selection left after removing `ids` (their dependents stay and re-pull them: caller detects it). */
function removeSelection(catalog, linked, ids) {
  for (const id of ids) {
    if (BASE_MODULES.includes(id)) throw new Error(`"${id}" is a base module and cannot be removed`);
    if (!linked.includes(id)) throw new Error(`"${id}" is not linked in this project`);
  }
  return linked.filter((id) => !ids.includes(id));
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => { process.exitCode = code; },
    (error) => { log.err(error.message); process.exitCode = 1; },
  );
}
