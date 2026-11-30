/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The switch of the pure rules (`pure/*`) onto the shared conversation core (P6, lot H2a). Three states, read at every call
// from the module setting `interaction_coreRules`:
//   off    the legacy code only (default; also the only state when the app passes no `core` option: nothing is installed here);
//   shadow the legacy result is returned; the core result is computed too, compared, and a difference is traced
//          (`interaction.core.shadow`, never a content: rule, difference code, a safe subject);
//   on     the core result is returned (a refusal the rule cannot express falls back to the legacy result, traced).
// This file imports nothing from the vendored core at run time (only types): the pure rules import it, and an app without the
// `core` option must never load the WASM.

import { vtrace } from '../../common/validation';
import { InteractionError } from '../errors/InteractionError';
import type { ConversationCoreFacade } from './loadConversationCore';

export type CoreRulesMode = 'off' | 'shadow' | 'on';

/** The rules that have a core counterpart (the value of the `rule` field of the traces). */
export type CoreRuleName = 'planDelivery' | 'answerableKinds' | 'validateNotice' | 'validateQuestion' | 'maskSecrets' | 'backoff' | 'chunk';

export type CoreUtil = ConversationCoreFacade['util'];

/** What the module installs once the core is loaded: the `util` entry and the live reading of the setting. */
export interface CoreRulesHandle {
  util: CoreUtil;
  mode(): CoreRulesMode;
}

/** One rule call: the legacy computation, its core counterpart, and how to compare them. */
export interface CoreRuleSpec<T> {
  rule: CoreRuleName;
  /** A safe correlation label (a notice type, a question kind…): code-shaped, never a content. A function: computed only when a trace is written. */
  subject?: string | (() => string | undefined);
  legacy: () => T;
  core: (util: CoreUtil) => T;
  /** How two results differ; `null` = equal. Default: deep equality, `result_differs` at path `*`. */
  differ?: (legacy: T, core: T) => CoreDifference | null;
  /** Difference codes expected by design (traced `info`, not `violation`). */
  benign?: readonly CoreDiffCode[];
}

export type CoreDiffCode = 'result_differs' | 'core_refused' | 'core_failed' | 'legacy_refused' | 'refusal_differs' | 'refusal_field' | 'chunk_layout';

/** A difference: its code and the path of the first differing value (fixed key names and indices only). */
export interface CoreDifference {
  diff: CoreDiffCode;
  at: string;
}

let installed: CoreRulesHandle | null = null;
/** > 0 while a rule runs: the rules it calls (a validation calls the masker) stay on their legacy path, one trace per rule call. */
let nesting = 0;

/** Installs the handle (the module does it at start-up, once the core is loaded); returns the function that removes it. */
export function installCoreRules(handle: CoreRulesHandle): () => void {
  installed = handle;
  return () => {
    if (installed === handle) installed = null;
  };
}

/** The effective state: always `off` when nothing is installed (no `core` option). A setting that cannot be read counts as `off`. */
export function currentCoreRulesMode(): CoreRulesMode {
  if (!installed) return 'off';
  try {
    return installed.mode();
  } catch {
    return 'off';
  }
}

type Outcome<T> = { status: 'value'; value: T } | { status: 'refused'; error: unknown };

function capture<T>(compute: () => T): Outcome<T> {
  try {
    return { status: 'value', value: compute() };
  } catch (error) {
    return { status: 'refused', error };
  }
}

function unwrap<T>(outcome: Outcome<T>): T {
  if (outcome.status === 'value') return outcome.value;
  throw outcome.error;
}

/** Code-shaped identity of a refusal (its code, and the field it points at), to compare two refusals without their messages. */
function refusalKey(error: unknown): { code: string; field: string } {
  if (error instanceof InteractionError) return { code: error.code, field: String(error.details?.field ?? '') };
  const code = error && typeof error === 'object' && 'code' in error ? String((error as { code: unknown }).code) : '';
  return { code: `other:${code}`, field: '' };
}

/** Two refusals: the same = no difference; the same code at another field = `refusal_field` (the verdict agrees); another code = `refusal_differs`. */
function compareRefusals(legacy: unknown, core: unknown): CoreDifference | null {
  const [a, b] = [refusalKey(legacy), refusalKey(core)];
  if (a.code !== b.code) return { diff: 'refusal_differs', at: '*' };
  return a.field === b.field ? null : { diff: 'refusal_field', at: '*' };
}

const isCoreRefusal = (error: unknown): boolean => !!error && typeof error === 'object' && (error as { code?: unknown }).code === 'INVALID_REQUEST';

/** The dotted path of the first difference between two JSON-like values (dates by instant); `null` when they are equal. */
export function valueDifference(a: unknown, b: unknown, path = ''): string | null {
  if (a instanceof Date || b instanceof Date) return a instanceof Date && b instanceof Date && a.getTime() === b.getTime() ? null : path || '*';
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return Object.is(a, b) ? null : path || '*';
  if (Array.isArray(a) !== Array.isArray(b)) return path || '*';
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
  for (const key of keys) {
    const at = path ? `${path}.${key}` : key;
    if (!(key in a) || !(key in b)) return at;
    const found = valueDifference((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key], at);
    if (found !== null) return found;
  }
  return null;
}

function compare<T>(spec: CoreRuleSpec<T>, legacy: Outcome<T>, core: Outcome<T>): CoreDifference | null {
  if (legacy.status === 'value' && core.status === 'value') {
    if (spec.differ) return spec.differ(legacy.value, core.value);
    const at = valueDifference(legacy.value, core.value);
    return at === null ? null : { diff: 'result_differs', at };
  }
  if (legacy.status === 'value' && core.status === 'refused') return { diff: isCoreRefusal(core.error) ? 'core_refused' : 'core_failed', at: '*' };
  if (legacy.status === 'refused' && core.status === 'value') return { diff: 'legacy_refused', at: '*' };
  if (legacy.status === 'refused' && core.status === 'refused') return compareRefusals(legacy.error, core.error);
  return null;
}

/** A path made of fixed key names and indices only: a key taken from the input never reaches a trace. */
function safePath(path: string): string {
  return path
    .split('.')
    .map((segment) => (/^(?:[A-Za-z]{1,24}|\d{1,4}|\*)$/.test(segment) ? segment : '*'))
    .join('.');
}

/** The correlation fields of a trace: the rule, and its subject when it has one. */
function subjectFields<T>(spec: CoreRuleSpec<T>): { rule: CoreRuleName; subject?: string } {
  const subject = typeof spec.subject === 'function' ? spec.subject() : spec.subject;
  return subject ? { rule: spec.rule, subject } : { rule: spec.rule };
}

function traceShadow<T>(spec: CoreRuleSpec<T>, found: CoreDifference | null): void {
  if (found === null) {
    vtrace('interaction.core.shadow', 'ok', () => subjectFields(spec));
    return;
  }
  const outcome = found.diff === 'refusal_field' || spec.benign?.includes(found.diff) ? 'info' : 'violation';
  vtrace('interaction.core.shadow', outcome, () => ({ ...subjectFields(spec), diff: found.diff, at: safePath(found.at) }));
}

function shadow<T>(handle: CoreRulesHandle, spec: CoreRuleSpec<T>): T {
  nesting += 1;
  try {
    const legacy = capture(spec.legacy);
    const core = capture(() => spec.core(handle.util));
    traceShadow(spec, compare(spec, legacy, core));
    return unwrap(legacy);
  } finally {
    nesting -= 1;
  }
}

function decide<T>(handle: CoreRulesHandle, spec: CoreRuleSpec<T>): T {
  nesting += 1;
  try {
    const core = capture(() => spec.core(handle.util));
    if (core.status === 'value') return core.value;
    if (core.error instanceof InteractionError) throw core.error;
    // A request the core refuses or cannot answer (a bound of the contract, a failure): the rule keeps its legacy answer, and says so.
    vtrace('interaction.core.shadow', 'violation', () => ({ ...subjectFields(spec), diff: isCoreRefusal(core.error) ? 'core_refused' : 'core_failed', at: '*' }));
    return spec.legacy();
  } finally {
    nesting -= 1;
  }
}

/**
 * Runs a rule according to the setting: `off` (or nothing installed, or called from inside another rule) = legacy; `shadow` =
 * legacy returned, core compared and traced; `on` = the core's answer. A refusal the core expresses as an `InteractionError`
 * (validation) is thrown as such.
 */
export function applyCoreRule<T>(spec: CoreRuleSpec<T>): T {
  const handle = installed;
  if (!handle || nesting > 0) return spec.legacy();
  const mode = currentCoreRulesMode();
  if (mode === 'shadow') return shadow(handle, spec);
  if (mode === 'on') return decide(handle, spec);
  return spec.legacy();
}
