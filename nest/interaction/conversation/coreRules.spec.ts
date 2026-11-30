/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

/** The switch of the pure rules onto the core (lot H2a): the three states, the shadow comparison and its trace, the fallbacks. */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { configureValidationTrace } from '../../common/validation';
import { InteractionError } from '../errors/InteractionError';
import { applyCoreRule, currentCoreRulesMode, installCoreRules, valueDifference, type CoreRuleSpec, type CoreRulesMode, type CoreUtil } from './coreRules';

const lines: string[] = [];
let mode: CoreRulesMode = 'off';
let uninstall: () => void = () => undefined;
const util = jest.fn() as unknown as CoreUtil;

beforeEach(() => {
  lines.length = 0;
  mode = 'off';
  configureValidationTrace({ env: { APP_ENV: 'dev', VALIDATION_TRACE: 'on', PROJECT_NAME: 'core-rules-test', VALIDATION_TRACE_PER_MINUTE: '1000' }, sink: { write: () => true }, log: (line) => lines.push(line), checkRoots: [__dirname + '/../..'] });
  uninstall = installCoreRules({ util, mode: () => mode });
});
afterEach(() => {
  uninstall();
  configureValidationTrace({ env: {}, sink: { write: () => false } });
});

const traces = (): Array<{ outcome: string; fields: Record<string, unknown> }> =>
  lines
    .map((line) => JSON.parse(line) as { check: string; outcome: string; fields: Record<string, unknown> })
    .filter((line) => line.check === 'interaction.core.shadow')
    .map(({ outcome, fields }) => ({ outcome, fields }));

/** A rule whose two sides are scripted; `core` is called with the installed `util`. */
function rule<T>(legacy: () => T, core: () => T, extra: Partial<CoreRuleSpec<T>> = {}): CoreRuleSpec<T> {
  return { rule: 'planDelivery', legacy: jest.fn(legacy), core: jest.fn(core), ...extra };
}

describe('off, and no core installed', () => {
  it('answers with the legacy code only, and never touches the core: nothing installed (the apps without the `core` option)', () => {
    uninstall();
    mode = 'on';
    const spec = rule(() => 'legacy', () => 'core');
    expect(currentCoreRulesMode()).toBe('off');
    expect(applyCoreRule(spec)).toBe('legacy');
    expect(spec.core).not.toHaveBeenCalled();
    expect(traces()).toEqual([]);
  });

  it('answers with the legacy code only when the core is installed but the setting says off', () => {
    const spec = rule(() => 'legacy', () => 'core');
    expect(applyCoreRule(spec)).toBe('legacy');
    expect(spec.core).not.toHaveBeenCalled();
    expect(traces()).toEqual([]);
  });

  it('an unreadable setting counts as off', () => {
    uninstall();
    uninstall = installCoreRules({ util, mode: () => { throw new Error('config not ready'); } });
    const spec = rule(() => 'legacy', () => 'core');
    expect(currentCoreRulesMode()).toBe('off');
    expect(applyCoreRule(spec)).toBe('legacy');
  });

  it('the removal of an older handle does not remove a newer one', () => {
    const removeOld = uninstall;
    uninstall = installCoreRules({ util, mode: () => 'shadow' });
    removeOld();
    expect(currentCoreRulesMode()).toBe('shadow');
  });
});

describe('shadow', () => {
  beforeEach(() => {
    mode = 'shadow';
  });

  it('returns the legacy answer, computes the core one, and traces ok when they are equal (rule and subject only)', () => {
    const spec = rule(() => ({ kind: 'a' }), () => ({ kind: 'a' }), { subject: 'info' });
    expect(applyCoreRule(spec)).toEqual({ kind: 'a' });
    expect(spec.core).toHaveBeenCalledTimes(1);
    expect(spec.core).toHaveBeenCalledWith(util);
    expect(traces()).toEqual([{ outcome: 'ok', fields: { rule: 'planDelivery', subject: 'info' } }]);
  });

  it('traces a violation with the dotted path of the first difference, and still returns the legacy answer', () => {
    const spec = rule(() => ({ entries: [{ kind: 'a', code: 'X' }] }), () => ({ entries: [{ kind: 'a', code: 'Y' }] }));
    expect(applyCoreRule(spec)).toEqual({ entries: [{ kind: 'a', code: 'X' }] });
    expect(traces()).toEqual([{ outcome: 'violation', fields: { rule: 'planDelivery', diff: 'result_differs', at: 'entries.0.code' } }]);
  });

  it('never traces a value: neither the answers nor a key taken from the input', () => {
    const secret = 'sk-FAKEabcdefghijklmnopqrstuvwxyz0123';
    applyCoreRule(rule(() => ({ [secret]: secret, name: secret }), () => ({ [secret]: 'x', name: 'y' })));
    const text = lines.join('\n');
    expect(text).not.toContain('FAKEabcdef');
    expect(traces()[0].fields.at).toBe('*');
  });

  it('a core that refuses where the rule answers is a core_refused violation; another failure is core_failed; the answer is the legacy one', () => {
    const refused = Object.assign(new Error('refused'), { code: 'INVALID_REQUEST', path: '/x' });
    expect(applyCoreRule(rule(() => 1, () => { throw refused; }))).toBe(1);
    expect(applyCoreRule(rule(() => 2, () => { throw new Error('wasm trap'); }))).toBe(2);
    expect(traces().map((trace) => trace.fields.diff)).toEqual(['core_refused', 'core_failed']);
    expect(traces().every((trace) => trace.outcome === 'violation')).toBe(true);
  });

  it('a legacy refusal is rethrown as it is; the core answering instead is a legacy_refused violation', () => {
    const refusal = new InteractionError('INVALID_NOTICE', { field: 'url' });
    expect(() => applyCoreRule(rule(() => { throw refusal; }, () => 'accepted'))).toThrow(refusal);
    expect(traces()).toEqual([{ outcome: 'violation', fields: { rule: 'planDelivery', diff: 'legacy_refused', at: '*' } }]);
  });

  it('two refusals: the same = ok; the same code at another field = info (the verdict agrees); another code = violation', () => {
    const refuse = (code: 'INVALID_NOTICE' | 'INVALID_QUESTION', field: string) => () => { throw new InteractionError(code, { field }); };
    const run = (legacy: () => never, core: () => never) => { try { applyCoreRule(rule<unknown>(legacy, core)); } catch { /* the legacy refusal */ } };
    run(refuse('INVALID_NOTICE', 'url'), refuse('INVALID_NOTICE', 'url'));
    run(refuse('INVALID_NOTICE', 'category'), refuse('INVALID_NOTICE', 'notice'));
    run(refuse('INVALID_NOTICE', 'url'), refuse('INVALID_QUESTION', 'url'));
    expect(traces().map((trace) => [trace.outcome, trace.fields.diff])).toEqual([['ok', undefined], ['info', 'refusal_field'], ['violation', 'refusal_differs']]);
  });

  it('a difference declared benign is traced info, not violation; one that is not stays a violation', () => {
    const differ = (legacy: number, core: number) => (legacy === core ? null : { diff: 'chunk_layout' as const, at: 'chunks.0' });
    applyCoreRule(rule(() => 1, () => 2, { differ, benign: ['chunk_layout'] }));
    applyCoreRule(rule(() => 1, () => 2, { differ }));
    expect(traces().map((trace) => trace.outcome)).toEqual(['info', 'violation']);
  });

  it('runs a rule called from inside another rule on its legacy code only (one trace per rule call, not per masked text)', () => {
    const inner = rule(() => 'in-legacy', () => 'in-core', { rule: 'maskSecrets' });
    const outer = rule(() => applyCoreRule(inner), () => 'in-core');
    expect(applyCoreRule(outer)).toBe('in-legacy');
    expect(inner.core).not.toHaveBeenCalled();
    expect(traces()).toHaveLength(1);
    // After the outer rule ended, the nesting is released.
    applyCoreRule(inner);
    expect(inner.core).toHaveBeenCalledTimes(1);
  });
});

describe('on', () => {
  beforeEach(() => {
    mode = 'on';
  });

  it('returns the core answer and does not run the legacy code', () => {
    const spec = rule(() => 'legacy', () => 'core');
    expect(applyCoreRule(spec)).toBe('core');
    expect(spec.legacy).not.toHaveBeenCalled();
    expect(traces()).toEqual([]);
  });

  it('throws the refusal the core expresses as an InteractionError (validation), without a trace', () => {
    const refusal = new InteractionError('INVALID_QUESTION', { field: 'actions' });
    expect(() => applyCoreRule(rule(() => 'legacy', () => { throw refusal; }))).toThrow(refusal);
    expect(traces()).toEqual([]);
  });

  it('a request the core refuses (a bound of its contract) or cannot answer keeps the legacy answer, traced as a violation', () => {
    const refused = Object.assign(new Error('refused'), { code: 'INVALID_REQUEST' });
    expect(applyCoreRule(rule(() => 'legacy-1', () => { throw refused; }, { subject: 'kind.x' }))).toBe('legacy-1');
    expect(applyCoreRule(rule(() => 'legacy-2', () => { throw new Error('trap'); }))).toBe('legacy-2');
    expect(traces()).toEqual([
      { outcome: 'violation', fields: { rule: 'planDelivery', diff: 'core_refused', at: '*', subject: 'kind.x' } },
      { outcome: 'violation', fields: { rule: 'planDelivery', diff: 'core_failed', at: '*' } },
    ]);
  });

  it('a legacy answer that fails in the fallback surfaces its own error', () => {
    const refused = Object.assign(new Error('refused'), { code: 'INVALID_REQUEST' });
    const own = new InteractionError('INVALID_NOTICE', { field: 'x' });
    expect(() => applyCoreRule(rule(() => { throw own; }, () => { throw refused; }))).toThrow(own);
  });
});

describe('valueDifference', () => {
  it('finds the first difference as a dotted path, compares dates by instant, and says nothing for equal values', () => {
    expect(valueDifference({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] })).toBeNull();
    expect(valueDifference({ a: [1, { b: 2 }] }, { a: [1, { b: 3 }] })).toBe('a.1.b');
    expect(valueDifference({ a: 1 }, { a: 1, b: 2 })).toBe('b');
    expect(valueDifference([1, 2], [1])).toBe('1');
    expect(valueDifference({ at: new Date(5) }, { at: new Date(5) })).toBeNull();
    expect(valueDifference({ at: new Date(5) }, { at: new Date(6) })).toBe('at');
    expect(valueDifference({ a: [] }, { a: {} })).toBe('a');
    expect(valueDifference(null, 0)).toBe('*');
    expect(valueDifference(NaN, NaN)).toBeNull();
  });
});
