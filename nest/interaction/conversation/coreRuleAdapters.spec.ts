/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

/** The core side of each pure rule (lot H2a), against the real vendored core: the request it builds and the VP value it gives back. */
import { beforeAll, describe, expect, it } from '@jest/globals';
import { InteractionError } from '../errors/InteractionError';
import type { PlanInput } from '../pure/deliveryPlan';
import type { InteractionQuestion, UserNotice } from '../types/interactionTypes';
import { answerableKindsViaCore, backoffViaCore, chunkDifference, chunkViaCore, fieldOfPath, maskViaCore, planDeliveryViaCore, validateNoticeViaCore, validateQuestionViaCore } from './coreRuleAdapters';
import type { CoreUtil } from './coreRules';
import { loadConversationCore } from './loadConversationCore';

let util: CoreUtil;
beforeAll(async () => {
  util = (await loadConversationCore()).facade.util;
});

function refusal(compute: () => unknown): string {
  try {
    compute();
    return 'accepted';
  } catch (error) {
    return error instanceof InteractionError ? `${error.code}:${String(error.details?.field)}` : `other:${String(error)}`;
  }
}

describe('fieldOfPath', () => {
  it('names the field of the module a core refusal path points at', () => {
    expect(fieldOfPath('/notice/noticeType', 'notice')).toBe('type');
    expect(fieldOfPath('/notice/title/raw', 'notice')).toBe('title');
    expect(fieldOfPath('/notice/data/a', 'notice')).toBe('data');
    expect(fieldOfPath('/notice', 'notice')).toBe('notice');
    expect(fieldOfPath(undefined, 'notice')).toBe('notice');
    expect(fieldOfPath('/question/summary/title', 'question')).toBe('summary.title');
    expect(fieldOfPath('/question/summary/fields/0/value', 'question')).toBe('summary.fields');
    expect(fieldOfPath('/question/summary', 'question')).toBe('summary');
    expect(fieldOfPath('/question/actions/1/id', 'question')).toBe('actions');
    expect(fieldOfPath('/question/expiresAt', 'question')).toBe('expiresAt');
  });
});

describe('planDeliveryViaCore', () => {
  const base: PlanInput = {
    category: 'info',
    priority: 'normal',
    enabledKinds: ['browser', 'telegram'],
    channels: [
      { kind: 'telegram', enabled: true, adminDisabled: false, position: 0, ready: true, notReadyCode: null },
      { kind: 'browser', enabled: true, adminDisabled: false, position: 0, ready: false, notReadyCode: 'NO_SUBSCRIPTION' },
    ],
    prefs: { quietHoursStart: null, quietHoursEnd: null, timezone: 'UTC', criticalBypass: true, routing: null },
    now: new Date('2026-11-10T23:30:00Z'),
  };

  it('gives the plan in the module\'s shape: send with a null code, skip with the code, in delivery order', () => {
    expect(planDeliveryViaCore(util, base, null)).toEqual([
      { kind: 'browser', send: false, code: 'NO_SUBSCRIPTION' },
      { kind: 'telegram', send: true, code: null },
    ]);
  });

  it('applies the quiet window the host resolved, to info only', () => {
    const quiet = { start: '22:00', end: '07:00', minute: 23 * 60 + 30 };
    expect(planDeliveryViaCore(util, base, quiet).find((entry) => entry.kind === 'telegram')).toEqual({ kind: 'telegram', send: false, code: 'QUIET_HOURS' });
    expect(planDeliveryViaCore(util, { ...base, category: 'security' }, quiet).find((entry) => entry.kind === 'telegram')?.send).toBe(true);
  });

  it('passes the routing of a category (null = every channel), the excluded kinds and the critical bypass', () => {
    const routed = { ...base, prefs: { ...base.prefs, routing: { info: ['browser'], approval: null } } };
    expect(planDeliveryViaCore(util, routed, null).find((entry) => entry.kind === 'telegram')).toEqual({ kind: 'telegram', send: false, code: 'ROUTED_OFF' });
    expect(planDeliveryViaCore(util, { ...base, excludeKinds: ['telegram'] }, null).find((entry) => entry.kind === 'telegram')).toEqual({ kind: 'telegram', send: false, code: 'ROUTED_OFF' });
    const critical = { ...base, priority: 'critical' as const };
    const quiet = { start: '22:00', end: '07:00', minute: 23 * 60 + 30 };
    expect(planDeliveryViaCore(util, critical, quiet).find((entry) => entry.kind === 'telegram')?.send).toBe(true);
    expect(planDeliveryViaCore(util, { ...critical, prefs: { ...base.prefs, criticalBypass: false } }, quiet).find((entry) => entry.kind === 'telegram')?.code).toBe('QUIET_HOURS');
  });
});

describe('answerableKindsViaCore', () => {
  const channels = [
    { kind: 'inapp', reply: true, proof: 'in_app' as const },
    { kind: 'telegram', reply: true, proof: 'link' as const },
    { kind: 'otp', reply: true, proof: 'code' as const },
  ];

  it('maps the proofs of the module (`in_app` → `inApp`) and filters like the module', () => {
    expect(answerableKindsViaCore(util, null, channels, false)).toEqual(['inapp', 'telegram', 'otp']);
    expect(answerableKindsViaCore(util, null, channels, true)).toEqual(['inapp']);
    expect(answerableKindsViaCore(util, ['telegram'], channels, false)).toEqual(['telegram']);
  });

  it('keeps the module\'s own rule when the core answers an empty list: never empty, `inapp` (invariant 1)', () => {
    expect(util({ fn: 'answerableKinds', requested: ['telegram'], channels: [{ kind: 'telegram', reply: true, proof: 'link' }], freshProof: true })).toEqual({ fn: 'answerableKinds', kinds: [] });
    expect(answerableKindsViaCore(util, ['telegram'], channels, true)).toEqual(['inapp']);
  });
});

describe('backoffViaCore, maskViaCore', () => {
  it('gives the 5 s × 2^(n-1) ladder up to 15 minutes, for the 20 failures at which the module stops counting', () => {
    expect([1, 2, 3, 4, 5, 8, 9, 10, 20].map((failures) => backoffViaCore(util, failures))).toEqual([5_000, 10_000, 20_000, 40_000, 80_000, 640_000, 900_000, 900_000, 900_000]);
    expect(backoffViaCore(util, 0)).toBe(5_000);
    expect(backoffViaCore(util, 500)).toBe(900_000);
  });

  it('masks the known shapes of secrets', () => {
    expect(maskViaCore(util, `x sk-${'A'.repeat(24)} y`)).toBe('x [secret hidden] y');
    expect(maskViaCore(util, 'plain text')).toBe('plain text');
  });
});

describe('chunkViaCore, chunkDifference', () => {
  it('cuts a plain text into at most `maxChunks` messages of at most `max` characters, the last one marked when cut', () => {
    expect(chunkViaCore(util, 'short', 100, 3)).toEqual(['short']);
    expect(chunkViaCore(util, '', 100, 3)).toEqual([]);
    const chunks = chunkViaCore(util, 'a'.repeat(250), 100, 3);
    expect(chunks.map((chunk) => chunk.length)).toEqual([100, 100, 50]);
    const cut = chunkViaCore(util, 'a'.repeat(450), 100, 3);
    expect(cut).toHaveLength(3);
    expect(cut[2].endsWith('…')).toBe(true);
  });

  it('classifies two cuts: equal, layout only (blank lines, boundaries, cut short), or a real difference (a word, a mask)', () => {
    expect(chunkDifference(['a b'], ['a b'])).toBeNull();
    expect(chunkDifference(['a\n\n\nb'], ['a\n\nb'])).toEqual({ diff: 'chunk_layout', at: 'chunks.0' });
    expect(chunkDifference(['aaa bb', 'b cc'], ['aaa', 'bbb cc'])).toEqual({ diff: 'chunk_layout', at: 'chunks.0' });
    expect(chunkDifference(['aaaa…'], ['aa…'])).toEqual({ diff: 'chunk_layout', at: 'chunks.0' });
    expect(chunkDifference(['a b'], ['a c'])).toEqual({ diff: 'result_differs', at: 'chunks.0' });
    expect(chunkDifference(['token sk-xyz'], ['token [secret hidden]'])).toEqual({ diff: 'result_differs', at: 'chunks.0' });
    expect(chunkDifference(['a b'], [])).toEqual({ diff: 'result_differs', at: 'chunks.0' });
  });
});

describe('validateNoticeViaCore', () => {
  const notice: UserNotice = { type: 'mcp.credential.created', source: 'mcp-access', category: 'security', title: { raw: '  Credential  ' } };

  it('gives the CleanNotice of the module: texts cleaned, absent optional fields null, priority defaulted', () => {
    expect(validateNoticeViaCore(util, notice)).toEqual({ type: 'mcp.credential.created', source: 'mcp-access', category: 'security', priority: 'normal', title: { raw: 'Credential' }, body: null, url: null, dedupKey: null, data: null });
    const full = validateNoticeViaCore(util, { ...notice, priority: 'critical', body: { key: 'k.b', params: { n: 2 } }, url: '/x/y', dedupKey: 'd1', data: { id: 'c1', ok: true, n: 3 } });
    expect(full).toMatchObject({ priority: 'critical', body: { key: 'k.b', params: { n: 2 } }, url: '/x/y', dedupKey: 'd1', data: { id: 'c1', ok: true, n: 3 } });
  });

  it('treats a null optional field as absent, like the module', () => {
    expect(validateNoticeViaCore(util, { ...notice, body: null as never, url: null as never, dedupKey: null as never, data: null as never, priority: null as never }).body).toBeNull();
  });

  it('refuses as the module does: INVALID_NOTICE with the field of the module', () => {
    expect(refusal(() => validateNoticeViaCore(util, { ...notice, type: 'Bad' }))).toBe('INVALID_NOTICE:type');
    expect(refusal(() => validateNoticeViaCore(util, { ...notice, source: 'x'.repeat(41) }))).toBe('INVALID_NOTICE:source');
    expect(refusal(() => validateNoticeViaCore(util, { ...notice, title: { raw: '   ' } }))).toBe('INVALID_NOTICE:title');
    expect(refusal(() => validateNoticeViaCore(util, { ...notice, url: 'https://evil.test' }))).toBe('INVALID_NOTICE:url');
    expect(refusal(() => validateNoticeViaCore(util, { ...notice, dedupKey: 'x'.repeat(129) }))).toBe('INVALID_NOTICE:dedupKey');
    expect(refusal(() => validateNoticeViaCore(util, { ...notice, data: { big: 'x'.repeat(300) } }))).toBe('INVALID_NOTICE:data');
    expect(refusal(() => validateNoticeViaCore(util, null as never))).toBe('INVALID_NOTICE:notice');
  });

  it('is STRICTER than the module on a link: a query string or a fragment is refused (no `?token=` in a link)', () => {
    expect(refusal(() => validateNoticeViaCore(util, { ...notice, url: '/a?b=1' }))).toBe('INVALID_NOTICE:url');
    expect(refusal(() => validateNoticeViaCore(util, { ...notice, url: '/a#b' }))).toBe('INVALID_NOTICE:url');
  });

  it('names the enclosing object when an enumeration value is out of range (the core points at `/notice`)', () => {
    expect(refusal(() => validateNoticeViaCore(util, { ...notice, category: 'other' as never }))).toBe('INVALID_NOTICE:notice');
  });
});

describe('validateQuestionViaCore', () => {
  const now = new Date('2026-11-10T10:00:00Z');
  const options = { now, maxTtlSeconds: 3600 };
  const question: InteractionQuestion = {
    kind: 'mcp.approval',
    source: 'mcp-access',
    correlationId: 'a1',
    category: 'approval',
    summary: { title: { raw: 'Approve?' }, fields: [{ label: { raw: 'Amount' }, value: '10 USDC' }] },
    actions: [
      { id: 'approve', label: { raw: 'Yes' }, style: 'primary' },
      { id: 'deny', label: { raw: 'No' }, style: 'danger' },
    ],
    expiresAt: new Date(now.getTime() + 60_000),
  };

  it('gives the CleanQuestion of the module: a Date, answerableFrom null when absent, fields only when given', () => {
    const clean = validateQuestionViaCore(util, question, options);
    expect(clean).toMatchObject({ kind: 'mcp.approval', answerableFrom: null, freshProof: false, summary: { title: { raw: 'Approve?' }, fields: [{ label: { raw: 'Amount' }, value: '10 USDC' }] } });
    expect(clean.expiresAt).toEqual(question.expiresAt);
    expect(validateQuestionViaCore(util, { ...question, summary: { title: { raw: 'x' } } }, options).summary).toEqual({ title: { raw: 'x' } });
    expect(validateQuestionViaCore(util, { ...question, answerableFrom: ['inapp', 'telegram'], freshProof: true }, options)).toMatchObject({ answerableFrom: ['inapp', 'telegram'], freshProof: true });
  });

  it('refuses as the module does, with its fields', () => {
    expect(refusal(() => validateQuestionViaCore(util, { ...question, actions: question.actions.slice(0, 1) }, options))).toBe('INVALID_QUESTION:actions');
    expect(refusal(() => validateQuestionViaCore(util, { ...question, expiresAt: now }, options))).toBe('INVALID_QUESTION:expiresAt');
    expect(refusal(() => validateQuestionViaCore(util, { ...question, expiresAt: new Date(now.getTime() + 7_200_000) }, options))).toBe('INVALID_QUESTION:expiresAt');
    expect(refusal(() => validateQuestionViaCore(util, { ...question, expiresAt: 5 as never }, options))).toBe('INVALID_QUESTION:expiresAt');
    expect(refusal(() => validateQuestionViaCore(util, { ...question, answerableFrom: [] }, options))).toBe('INVALID_QUESTION:answerableFrom');
    expect(refusal(() => validateQuestionViaCore(util, { ...question, summary: { title: { raw: 'x' }, url: 'https://x.test' } }, options))).toBe('INVALID_QUESTION:summary.url');
    expect(refusal(() => validateQuestionViaCore(util, null as never, options))).toBe('INVALID_QUESTION:question');
  });

  it('is STRICTER than the module on a fresh proof: it must be answerable from the app (`inapp` in `answerableFrom`)', () => {
    expect(refusal(() => validateQuestionViaCore(util, { ...question, freshProof: true, answerableFrom: ['telegram'] }, options))).toBe('INVALID_QUESTION:answerableFrom');
  });
});
