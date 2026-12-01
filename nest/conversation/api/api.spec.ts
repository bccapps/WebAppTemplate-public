/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Lot CX0, without a database: the keys of a question, the checks of an `ask`, a gate's refusal codes, the report of a notice, the admin guard's rule, the
// admin routes' options, the secret masker the module exports (the connector framework's, the parity of the core's `util maskSecrets`), and from the review:
// what an erased question owes its app, and the warning for an app handlers class that does not delegate the API's questions.
import { beforeAll, describe, expect, it, jest } from '@jest/globals';
import { Injectable, Logger } from '@nestjs/common';
import { util } from '../core/facade/cjs';
import type { Question } from '../core/types';
import { outcomesOwedOnErasure } from '../host/ConversationErasure';
import { MemoryLog } from '../testing/conversationHarness';
import { isAdminRequest } from '../admin/ConversationAdminInterceptor';
import { resolveAdminRoutes } from '../admin/ConversationAdminController';
import { loadCoreOnce } from '../notify/testing/notifyRig.testkit';
import { ConversationAnswerBindings } from './ConversationAnswerBindings';
import { ConversationApiHandlers, refusalCodeOf } from './ConversationApiHandlers';
import { ConversationApi, delegatesToApiHandlers, reportOf } from './ConversationApi';
import { SECRET_MASK, maskKnownSecrets } from './index';
import { checkedQuestion, recipientsOf } from './questionChecks';
import { questionConversationId, questionNoticeKey, sourceOfQuestionConversation } from './questionKeys';

beforeAll(() => loadCoreOnce());

describe('the keys of a question', () => {
  it('one conversation per (source, correlationId); a long correlation id is hashed; a bad source or an empty id names none', () => {
    expect(questionConversationId('mcp-access', 'a1')).toBe('q:mcp-access:a1');
    const long = questionConversationId('app', 'x'.repeat(201)) as string;
    expect(long).toMatch(/^q:app:h:[0-9a-f]{64}$/);
    expect([questionConversationId('Bad Source', 'a'), questionConversationId('app', ''), questionConversationId('', 'a')]).toEqual([null, null, null]);
    expect([sourceOfQuestionConversation('q:mcp-access:a1'), sourceOfQuestionConversation('msg:1'), sourceOfQuestionConversation('q:app:')]).toEqual(['mcp-access', null, null]);
    expect(questionNoticeKey('h', 'opened', 1)).toMatch(/^q:[0-9a-f]{32}$/);
    expect(questionNoticeKey('h', 'reminder', 5)).toMatch(/^q:[0-9a-f]{32}:reminder:5$/);
  });

  it('the recipients of an ask: 1 to 20 distinct positive ids', () => {
    expect(recipientsOf(3)).toEqual([3]);
    expect(recipientsOf([3, 3, 4])).toEqual([3, 4]);
    for (const bad of [[], [0], [-1], [1.5], Array.from({ length: 21 }, (_, i) => i + 1)]) expect(() => recipientsOf(bad)).toThrow(/INVALID_QUESTION/);
  });

  it('a kind binds once, to one source; a malformed binding is refused', () => {
    const bindings = new ConversationAnswerBindings();
    const unbind = bindings.bind('a.kind', () => undefined, { source: 'app', gate: { apply: async () => undefined, timeoutMs: 999_999 } });
    expect(bindings.of('a.kind', 'app')?.gateTimeoutMs).toBe(30_000);
    expect(bindings.of('a.kind', 'other')).toBeNull();
    expect(() => bindings.bind('a.kind', () => undefined, { source: 'app' })).toThrow(/KIND_TAKEN/);
    for (const [kind, source, gate] of [['Bad Kind', 'app', undefined], ['b.kind', 'Bad', undefined], ['b.kind', 'app', {}]] as const) expect(() => bindings.bind(kind, () => undefined, { source, gate: gate as never })).toThrow(/INVALID_INPUT/);
    unbind();
    expect(bindings.of('a.kind', 'app')).toBeNull();
  });
});

describe('the checks of a question', () => {
  const question = (extra: Partial<Question> = {}): Question => ({
    kind: 'a.kind',
    source: 'app',
    correlationId: 'c-1',
    category: 'approval',
    summary: { title: { raw: 'Deploy' }, fields: [] },
    actions: [{ id: 'yes', label: { raw: 'Yes' }, style: 'primary' }, { id: 'no', label: { raw: 'No' }, style: 'danger' }],
    expiresAt: Date.now() + 60_000,
    ...extra,
  });

  it('a question of the API offers actions only: free text is refused before the core sees it', () => {
    expect(checkedQuestion(question({ allowFreeText: false }), Date.now()).kind).toBe('a.kind');
    expect(() => checkedQuestion(question({ allowFreeText: true }), Date.now())).toThrow(/INVALID_QUESTION \(allowFreeText\)/);
  });
});

describe('what an erased question owes its app', () => {
  const NOW = 1_800_000_000_000;
  const q = { kind: 'k', source: 'app', correlationId: 'c' };
  const answer = { actionId: 'yes', via: 'inapp', answeredBy: 'u:1', at: NOW - 9 };
  const body = (status: string, state: string, extra: Record<string, unknown> = {}) => JSON.stringify({ id: 't', question: q, recipients: ['u:1'], status, expiresAt: NOW - 3, dispatch: { state, attempts: 0 }, ...extra });

  it('an open ticket: cancelled now; a closed one not handed over yet (pending): its own outcome; anything else: nothing', () => {
    const owed = outcomesOwedOnErasure([body('open', 'none'), body('answered', 'pending', { answer }), body('expired', 'pending'), body('cancelled', 'pending', { cancelReason: 'x' }), body('answered', 'done', { answer }), body('expired', 'failed'), '{not json', '{}'], NOW);
    expect(owed).toEqual([
      { ticketId: 't', ...q, closure: 'cancelled', at: NOW },
      { ticketId: 't', ...q, closure: 'answered', answer, at: answer.at },
      { ticketId: 't', ...q, closure: 'expired', at: NOW - 3 },
      { ticketId: 't', ...q, closure: 'cancelled', at: NOW },
    ]);
  });
});

describe('an app handlers class must delegate the API\'s questions', () => {
  @Injectable()
  class Delegating {
    constructor(readonly questions: ConversationApiHandlers) {}
  }
  @Injectable()
  class Own {
    constructor(readonly bindings: ConversationAnswerBindings) {}
  }
  class Subclass extends ConversationApiHandlers {}

  it('is seen for the module class, a subclass and a class that injects it; never for one that does not', () => {
    expect([ConversationApiHandlers, Subclass, Delegating, Own, class {}].map(delegatesToApiHandlers)).toEqual([true, true, true, false, false]);
  });

  it('the first binding with a class that does not delegate warns once (a violation), never refuses; a delegating one is an ok', () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const apiWith = (handlersClass: Function, log: MemoryLog) => {
      const none = {} as never;
      return new ConversationApi(none, none, new ConversationAnswerBindings(), none, none, none, none, none, none, null, none, log, undefined, handlersClass as never);
    };
    const log = new MemoryLog();
    const api = apiWith(Own, log);
    api.onAnswer('a.kind', () => undefined, { source: 'app' });
    api.onAnswer('b.kind', () => undefined, { source: 'app' });
    expect(log.of('conversation.api.handlers')).toEqual([expect.objectContaining({ outcome: 'violation', fields: { code: 'HANDLERS_NOT_DELEGATING' } })]);
    expect(warn).toHaveBeenCalledTimes(1);
    const fine = new MemoryLog();
    apiWith(Delegating, fine).onAnswer('a.kind', () => undefined, { source: 'app' });
    expect(fine.of('conversation.api.handlers')).toEqual([expect.objectContaining({ outcome: 'ok', fields: { delegates: true } })]);
    warn.mockRestore();
  });
});

describe('gate codes and reports', () => {
  it('a gate\'s refusal is its own plain code upper-cased, never free text', () => {
    expect(refusalCodeOf(Object.assign(new Error('x'), { code: 'approval_closed' }))).toBe('APPROVAL_CLOSED');
    for (const error of [new Error('SELECT * FROM users'), { code: 'has spaces' }, { code: 42 }, null]) expect(refusalCodeOf(error)).toBe('ANSWER_REFUSED');
  });

  it('a notice report says delivered (one external sent), in-app only, inactive, or failed', () => {
    const base = { userId: 1, noticeId: 'n', inbox: 'stored' as const };
    expect(reportOf({ ...base, external: [{ kind: 'webpush', status: 'sent' }] }).outcome).toBe('delivered');
    expect(reportOf({ ...base, external: [{ kind: 'webpush', status: 'skipped', reason: 'QUIET_HOURS' }] }).outcome).toBe('inapp_only');
    expect(reportOf({ ...base, inbox: 'skipped', noticeId: null, external: [] }).outcome).toBe('inactive');
    // A failure is never taken for an inactive account, nor for a delivery, even with the box entry written before the error.
    expect(reportOf({ ...base, inbox: 'failed', noticeId: null, external: [] }).outcome).toBe('failed');
    expect(reportOf({ ...base, inbox: 'failed', external: [{ kind: 'webpush', status: 'sent' }] }).outcome).toBe('failed');
  });
});

describe('the admin guard\'s rule', () => {
  const directory = (admins: number[], active: number[] = admins) => ({ isAdmin: async (id: number) => admins.includes(id), isActive: async (id: number) => active.includes(id) });

  it('an ACTIVE administrator per the directory, read now; an app without accounts has its operator', async () => {
    const dir = directory([3], [3, 5]);
    expect(await isAdminRequest({ user: { kind: 'user', id: 3, admin: true } }, dir)).toBe(true);
    expect(await isAdminRequest({ user: { kind: 'admin-token', id: 0, admin: true } }, dir)).toBe(true);
    expect(await isAdminRequest({ user: { kind: 'local-trust', id: 0, admin: true } }, dir)).toBe(true);
  });

  it('refuses no principal, a non-admin flag, an API token, a service or MCP principal, a demoted or inactive administrator, an unknown kind', async () => {
    const dir = directory([3, 4], [3, 5]);
    const refused = [
      {},
      { user: null },
      { user: { kind: 'user', id: 3, admin: false } },
      { user: { kind: 'user', id: 3, admin: true, isApiToken: true } },
      { user: { kind: 'user', id: 3, admin: true }, servicePrincipal: {} },
      { user: { kind: 'user', id: 3, admin: true }, mcpPrincipal: {} },
      { user: { kind: 'user', id: 3, admin: true }, mcpCredential: {} },
      { user: { kind: 'user', id: 5, admin: true } },
      { user: { kind: 'user', id: 4, admin: true } },
      { user: { kind: 'user', id: '3', admin: true } },
      { user: { kind: 'service', id: 3, admin: true } },
    ];
    for (const request of refused) expect(await isAdminRequest(request as never, dir)).toBe(false);
    expect(await isAdminRequest({ user: { kind: 'user', id: 3, admin: true } }, { isAdmin: async () => { throw new Error('down'); }, isActive: async () => true })).toBe(false);
  });

  it('the admin routes are off unless asked; the app\'s channel names must be channel names', () => {
    expect([resolveAdminRoutes(undefined), resolveAdminRoutes(false)]).toEqual([null, null]);
    expect(resolveAdminRoutes(true)).toEqual({ channels: [] });
    expect(resolveAdminRoutes({ channels: ['messaging'] })).toEqual({ channels: ['messaging'] });
    expect(() => resolveAdminRoutes({ channels: ['Bad Name'] })).toThrow(/routes.admin.channels/);
  });
});

describe('the secret masker the module exports', () => {
  // Fake secrets built at run time (never a literal the secret scanner would flag).
  const join = (...parts: string[]): string => parts.join('');
  const samples = [
    `key ${join('sk-ant-', 'api03-', 'A'.repeat(40))} in a summary`,
    `token ${join('ghp', '_', '0123456789abcdefghij', 'ABCDEFGHIJ012345')} here`,
    `Authorization: ${join('Bea', 'rer')} abc.def.ghi`,
    `bot ${join('123456789', ':', 'AAH', '-test-token-of-the-bot-0123456789ab')}`,
    `aws ${join('AK', 'IA', 'IOSFODNN7EXAMPLE')} and plain words`,
    'nothing secret: deploy web-01 to production',
  ];

  it('masks the known shapes, leaves plain words, and is the core\'s own rule (`util maskSecrets`), idempotent', () => {
    for (const text of samples) {
      const masked = maskKnownSecrets(text);
      const core = util({ fn: 'maskSecrets', text });
      expect([text, masked]).toEqual([text, core.fn === 'maskSecrets' ? core.text : null]);
      expect(maskKnownSecrets(masked)).toBe(masked);
    }
    expect(maskKnownSecrets(samples[0])).toContain(SECRET_MASK);
    expect(maskKnownSecrets(samples[5])).toBe(samples[5]);
  });
});
