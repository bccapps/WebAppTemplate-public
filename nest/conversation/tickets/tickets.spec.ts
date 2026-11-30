/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The pure parts of the tickets routes: validation of what the client sends, the human-session rule, the words of a refusal, the DTO, the proof table.
import { describe, expect, it, jest } from '@jest/globals';
import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { HttpException } from '@nestjs/common';
import { lastValueFrom, of, throwError } from 'rxjs';
import type { CycleResult, EngineAction, EngineEvent, Ticket } from '../core/kits/nest';
import { resolveConversationOptions } from '../conversationOptions';
import { stepUpPurposeOf } from '../ports';
import { MemoryLog } from '../testing/conversationHarness';
import { closedError, cycleRefusal, gateCode, rejectError, type AnswerContext } from './answerOutcome';
import { ConversationAnswerProofs } from './ConversationAnswerProofs';
import { ConversationTicketError, ConversationTicketErrorInterceptor, ConversationTicketHttpException, safeErrorCode } from './ConversationTicketError';
import { ConversationHumanSessionInterceptor, humanUserOf } from './humanSession';
import { withProofHandler } from './proofHandler';
import { parseAnswerBody, parseOpenQuery, parseTicketRef } from './ticketBodies';
import { encodeTicketHandle } from './ticketHandle';
import { toTicketDto } from './ticketDto';
import { CONVERSATION_FRESH_PROOF_METHODS, DEFAULT_PARTICIPANT_RULE, StandardHumanSession, conversationParticipantId, resolveTicketRoutes, standardHumanSessionUserId, type ConversationRequest } from './ticketPorts';

const codeOf = (work: () => unknown): string | undefined => {
  try {
    work();
  } catch (error) {
    return (error as ConversationTicketError).code;
  }
  return undefined;
};

describe('ticketBodies', () => {
  it('parseTicketRef admits a ticket handle and answers NOT_FOUND (never INVALID) for anything else, so a malformed handle tells nothing', () => {
    const ref = { conversationId: 'q:agenthub:1', ticketId: '3f2c1a9e-0000-4000-8000-000000000001' };
    expect(parseTicketRef(encodeTicketHandle(ref))).toEqual(ref);
    expect(parseTicketRef(encodeTicketHandle({ conversationId: 'msg:x', ticketId: 't:1.a_b-c' }))).toEqual({ conversationId: 'msg:x', ticketId: 't:1.a_b-c' });
    // A bare ticket id (the old public identifier) is no handle any more.
    for (const bad of ['', 'a b', 'a/b', 'x'.repeat(2000), undefined, 12, null, '../etc', ref.ticketId, '..', '...']) expect(codeOf(() => parseTicketRef(bad))).toBe('NOT_FOUND');
  });

  it('parseOpenQuery admits no query or open=1 only', () => {
    expect(() => parseOpenQuery(undefined)).not.toThrow();
    expect(() => parseOpenQuery('1')).not.toThrow();
    for (const bad of ['0', '', 'true', 1]) expect(codeOf(() => parseOpenQuery(bad))).toBe('INVALID_INPUT');
  });

  it('parseAnswerBody keeps actionId, proof and surface, refuses a malformed known field and ignores an unknown one', () => {
    expect(parseAnswerBody({ actionId: 'approve' })).toEqual({ actionId: 'approve', stepUpProof: null, surface: null });
    expect(parseAnswerBody({ actionId: 'approve', stepUpProof: 'p1', surface: 'quest', extra: 1 })).toEqual({ actionId: 'approve', stepUpProof: 'p1', surface: 'quest' });
    expect(parseAnswerBody({ actionId: 'approve', stepUpProof: null, surface: null })).toMatchObject({ stepUpProof: null, surface: null });
    for (const body of [null, 'x', [], {}, { actionId: 3 }, { actionId: '' }, { actionId: 'a b' }, { actionId: 'x'.repeat(65) }, { actionId: 'a', stepUpProof: '' }, { actionId: 'a', stepUpProof: 'x'.repeat(129) }, { actionId: 'a', stepUpProof: 4 }, { actionId: 'a', surface: 'Web' }, { actionId: 'a', surface: 'x'.repeat(33) }]) {
      expect(codeOf(() => parseAnswerBody(body))).toBe('INVALID_INPUT');
    }
  });
});

describe('the human-session rule', () => {
  const req = (user: Record<string, unknown> | undefined, extra: Record<string, unknown> = {}): ConversationRequest => ({ user, ...extra }) as ConversationRequest;
  const session = { id: 7, admin: false, kind: 'user', isHumanSession: true };

  it('the default admits only a marked user session, and names the user', () => {
    expect(standardHumanSessionUserId(req(session))).toBe(7);
    expect(new StandardHumanSession().userIdOf(req({ ...session, admin: true }))).toBe(7);
  });

  it('the default refuses local-trust (even with an id), the admin key, API tokens, machine credentials, an unmarked or malformed principal', () => {
    for (const user of [undefined, { ...session, kind: 'local-trust' }, { ...session, kind: 'admin-token' }, { ...session, isApiToken: true }, { ...session, isHumanSession: 'true' }, { id: 7, kind: 'user' }, { ...session, id: 0 }, { ...session, id: 1.5 }]) {
      expect(standardHumanSessionUserId(req(user as Record<string, unknown> | undefined))).toBeNull();
    }
    for (const extra of [{ servicePrincipal: {} }, { mcpPrincipal: {} }, { mcpCredential: {} }]) expect(standardHumanSessionUserId(req(session, extra))).toBeNull();
  });

  const run = (rule: { userIdOf(r: ConversationRequest): unknown }, request: object) => {
    const context = { switchToHttp: () => ({ getRequest: () => request }) } as unknown as ExecutionContext;
    return new ConversationHumanSessionInterceptor(rule as never).intercept(context, { handle: () => of('next') } as CallHandler);
  };

  it('the guard lets a named person through and remembers who; a rule that says null, a non-integer, 0, negative or throws is the same 401 (fail closed)', async () => {
    const request = {};
    expect(await lastValueFrom(run({ userIdOf: () => 7 }, request))).toBe('next');
    expect(humanUserOf(request)).toBe(7);
    for (const rule of [{ userIdOf: () => null }, { userIdOf: () => 0 }, { userIdOf: () => -3 }, { userIdOf: () => 2.5 }, { userIdOf: () => '7' }, { userIdOf: () => { throw new Error('boom'); } }]) {
      expect(() => run(rule, {})).toThrow(expect.objectContaining({ code: 'AUT', message: 'Unauthorized' }) as never);
    }
    expect(() => humanUserOf({})).toThrow(/Unauthorized/);
  });
});

describe('resolveTicketRoutes', () => {
  it('is off unless asked, and carries its defaults', () => {
    expect(resolveTicketRoutes(undefined)).toBeNull();
    expect(resolveTicketRoutes(false)).toBeNull();
    const on = resolveTicketRoutes(true);
    expect(on).toMatchObject({ surfaces: ['web', 'quest'], freshProofMethods: ['wallet', 'totp'] });
    expect(conversationParticipantId(7)).toBe('u:7');
    expect(DEFAULT_PARTICIPANT_RULE.idOf(7)).toBe('u:7');
    expect(CONVERSATION_FRESH_PROOF_METHODS).toEqual(['wallet', 'totp']);
  });

  it('takes the app\'s own surfaces and methods, and refuses a mistake at setup', () => {
    const own = resolveTicketRoutes({ surfaces: ['web'], freshProofMethods: ['totp'] });
    expect(own).toMatchObject({ surfaces: ['web'], freshProofMethods: ['totp'] });
    expect(() => resolveTicketRoutes({ surfaces: [] })).toThrow(/surfaces/);
    expect(() => resolveTicketRoutes({ surfaces: ['Web'] })).toThrow(/surfaces/);
    expect(() => resolveTicketRoutes({ freshProofMethods: [] })).toThrow(/freshProofMethods/);
    expect(() => resolveTicketRoutes({ freshProofMethods: ['Wal let'] })).toThrow(/freshProofMethods/);
  });

  it('refuses the routes together with an app ticket store (they read vcc_ticket)', () => {
    expect(() => resolveConversationOptions({ directory: class {} as never, routes: { tickets: true }, ticketStore: class {} as never })).toThrow(/ticketStore/);
    expect(resolveConversationOptions({ directory: class {} as never }).tickets).toBeNull();
  });
});

describe('answerOutcome', () => {
  const context: AnswerContext = { freshProof: true, methods: ['wallet'], purpose: stepUpPurposeOf('c1', 't1') };

  it('words each refusal of the core: not found for a stranger, invalid answer, channel, surface, assurance, busy, and a code for the rest', () => {
    const code = (reason: string, ctx = context) => {
      const result = rejectError(reason, ctx);
      return result === 'closed' ? 'closed' : [result.code, result.details];
    };
    expect(code('ticketClosed')).toBe('closed');
    expect(code('unknownCard')).toEqual(['NOT_FOUND', {}]);
    expect(code('notRecipient')).toEqual(['NOT_FOUND', {}]);
    expect(code('invalidAnswer')).toEqual(['INVALID_INPUT', { field: 'actionId' }]);
    expect(code('channelNotAllowed')).toEqual(['CHANNEL_NOT_ALLOWED', {}]);
    expect(code('freshProof')).toEqual(['CHANNEL_NOT_ALLOWED', { reason: 'SURFACE' }]);
    expect(code('assurance')).toEqual(['STEP_UP_REQUIRED', { methods: ['wallet'], purpose: stepUpPurposeOf('c1', 't1') }]);
    expect(code('assurance', { ...context, freshProof: false })).toEqual(['ANSWER_REFUSED', { reason: 'ASSURANCE' }]);
    expect(code('ticketBusy')).toEqual(['IN_PROGRESS', {}]);
    expect(code('untrusted')).toEqual(['ANSWER_REFUSED', { reason: 'UNTRUSTED' }]);
  });

  it('gateCode keeps a plain code and turns anything else into ERROR', () => {
    expect(gateCode('ALREADY_HANDLED')).toBe('ALREADY_HANDLED');
    for (const bad of ['lower', 'with space', 'X', '', undefined, 5, 'A'.repeat(42)]) expect(gateCode(bad)).toBe('ERROR');
  });

  const cycle = (actions: EngineAction[], fed: EngineEvent[] = []): CycleResult => ({ conversationId: 'c', actions, fed, errors: [], wakeAt: undefined, rounds: 1, revision: 1, lastT: 1 });
  const reject = (reason: string, updateRef = 'u1'): EngineAction => ({ type: 'resolved', resolution: { type: 'reject', updateRef, reason } as never });

  it('cycleRefusal reads the core\'s refusal of THIS input first, then what the handlers said, and ignores another input or ticket', () => {
    expect(cycleRefusal(cycle([reject('unknownCard')]), 't1', 'u1', context)).toMatchObject({ code: 'NOT_FOUND' });
    expect(cycleRefusal(cycle([reject('unknownCard', 'other')]), 't1', 'u1', context)).toBeNull();
    expect(cycleRefusal(cycle([reject('ticketClosed')]), 't1', 'u1', context)).toBe('closed');
    const fed = (event: unknown): EngineEvent[] => [event as EngineEvent];
    expect(cycleRefusal(cycle([], fed({ type: 'answerChecked', t: 1, ticketId: 't1', updateRef: 'u1', verdict: { type: 'refuse', code: 'NO' } })), 't1', 'u1', context)).toMatchObject({ code: 'ANSWER_REFUSED', details: { reason: 'NO' } });
    expect(cycleRefusal(cycle([], fed({ type: 'answerChecked', t: 1, ticketId: 't1', updateRef: 'other', verdict: { type: 'refuse', code: 'NO' } })), 't1', 'u1', context)).toBeNull();
    expect(cycleRefusal(cycle([], fed({ type: 'answerChecked', t: 1, ticketId: 't1', updateRef: 'u1', verdict: { type: 'allow' } })), 't1', 'u1', context)).toBeNull();
    expect(cycleRefusal(cycle([], fed({ type: 'proofConsumed', t: 1, ticketId: 't1', until: 5, valid: false })), 't1', 'u1', context)).toMatchObject({ code: 'STEP_UP_REQUIRED', details: { methods: ['wallet'] } });
    expect(cycleRefusal(cycle([], fed({ type: 'proofConsumed', t: 1, ticketId: 't1', until: 5, valid: true })), 't1', 'u1', context)).toBeNull();
    expect(cycleRefusal(cycle([], fed({ type: 'answerApplied', t: 1, ticketId: 't1', until: 5, result: { type: 'refused', code: 'STALE' } })), 't1', 'u1', context)).toMatchObject({ details: { reason: 'STALE' } });
    expect(cycleRefusal(cycle([], fed({ type: 'answerApplied', t: 1, ticketId: 't1', until: 5, result: { type: 'uncertain' } })), 't1', 'u1', context)).toMatchObject({ code: 'IN_PROGRESS' });
    expect(cycleRefusal(cycle([], fed({ type: 'answerApplied', t: 1, ticketId: 't2', until: 5, result: { type: 'refused', code: 'STALE' } })), 't1', 'u1', context)).toBeNull();
    expect(cycleRefusal(cycle([]), 't1', 'u1', context)).toBeNull();
  });

  it('closedError says why a ticket is closed: answered (with channel and time), cancelled, expired (by status or by time), else already answered', () => {
    const ticket = (extra: Partial<Ticket>): Ticket => ({ id: 't1', recipients: ['u:7'], status: 'open', expiresAt: 5000, dispatch: { state: 'none', attempts: 0 }, question: {} as never, ...extra });
    expect(closedError(ticket({ status: 'answered', answer: { actionId: 'a', via: 'telegram', answeredBy: 'u:8', at: 1000 } }), 10)).toMatchObject({ code: 'ALREADY_ANSWERED', details: { via: 'telegram', at: new Date(1000).toISOString() } });
    expect(closedError(ticket({ status: 'cancelled' }), 10).code).toBe('CANCELLED');
    expect(closedError(ticket({ status: 'expired' }), 10).code).toBe('EXPIRED');
    expect(closedError(ticket({ status: 'open', expiresAt: 5 }), 10).code).toBe('EXPIRED');
    expect(closedError(ticket({ status: 'open' }), 10).code).toBe('ALREADY_ANSWERED');
  });
});

describe('toTicketDto', () => {
  const ticket = (extra: Partial<Ticket> = {}, question: Record<string, unknown> = {}): Ticket => ({
    id: 't1',
    recipients: ['u:7'],
    status: 'open',
    expiresAt: 1_800_000_000_000,
    dispatch: { state: 'none', attempts: 0 },
    question: { kind: 'k', source: 's', correlationId: 'c', category: 'approval', summary: { title: { key: 'x' }, fields: [] }, actions: [{ id: 'approve', label: { raw: 'A' }, style: 'primary' }], expiresAt: 1, ...question } as never,
    ...extra,
  });

  it('shows the summary, the actions (allowed here by default), no step-up for a plain question, and who answered', () => {
    const open = toTicketDto(ticket(), 'u:7', 'c1');
    expect(open).toMatchObject({ id: encodeTicketHandle({ conversationId: 'c1', ticketId: 't1' }), kind: 'k', source: 's', status: 'open', freshProofRequired: false, stepUpPurpose: null, answerableFrom: ['inapp'], answeredByMe: false, answeredVia: null, expiresAt: new Date(1_800_000_000_000).toISOString() });
    expect(open.summary).toEqual({ title: { key: 'x' }, body: null, fields: [], url: null });
    expect(open.actions).toEqual([{ id: 'approve', label: { raw: 'A' }, style: 'primary', allowedHere: true }]);
    const answered = toTicketDto(ticket({ status: 'answered', answer: { actionId: 'approve', via: 'inapp', answeredBy: 'u:7', at: 5 } }), 'u:7', 'c1');
    expect([answered.answeredByMe, answered.answeredVia, answered.answeredAt]).toEqual([true, 'inapp', new Date(5).toISOString()]);
    expect(toTicketDto(ticket({ status: 'answered', answer: { actionId: 'approve', via: 'inapp', answeredBy: 'u:7', at: 5 } }), 'u:8', 'c1').answeredByMe).toBe(false);
  });

  it('marks an action not allowed here when the question excludes the in-app channel, and carries the step-up purpose of a freshProof one', () => {
    expect(toTicketDto(ticket({}, { answerableFrom: ['telegram'] }), 'u:7', 'c1')).toMatchObject({ answerableFrom: ['telegram'], actions: [{ allowedHere: false }] });
    expect(toTicketDto(ticket({}, { freshProof: true }), 'u:7', 'c1')).toMatchObject({ freshProofRequired: true, stepUpPurpose: stepUpPurposeOf('c1', 't1') });
  });

  it('the same ticket id in two conversations is two handles and two purposes (the id alone names nothing)', () => {
    const one = toTicketDto(ticket({}, { freshProof: true }), 'u:7', 'c1');
    const two = toTicketDto(ticket({}, { freshProof: true }), 'u:7', 'c2');
    expect(one.id).not.toBe(two.id);
    expect(one.stepUpPurpose).not.toBe(two.stepUpPurpose);
  });
});

describe('ConversationAnswerProofs', () => {
  const future = () => Date.now() + 15_000;
  const request = () => ({ ticketId: 't1', updateRef: 'u1', participantId: 'u:7', until: future() });
  const context = { conversationId: 'c1' };
  const proof = { proofId: 'p1', userId: 7, participantId: 'u:7', conversationId: 'c1', ticketId: 't1', request: { id: 'req' } };
  const build = (stepUp: unknown = { consume: jest.fn(async () => true), methods: async () => [] }) => {
    const log = new MemoryLog();
    return { log, proofs: new ConversationAnswerProofs(stepUp as never, { background: false, kitTickets: true, tickets: resolveTicketRoutes(true), participants: DEFAULT_PARTICIPANT_RULE }, log), stepUp: stepUp as { consume: jest.Mock } };
  };

  it('consumes the stashed proof ONCE, with the ticket\'s purpose, the person, the accepted methods and the answering request; a second consume finds nothing', async () => {
    const { proofs, stepUp, log } = build();
    expect(proofs.stash('u1', proof)).toBe(true);
    expect(await proofs.consume(request(), context)).toBe(true);
    expect(stepUp.consume).toHaveBeenCalledWith('p1', stepUpPurposeOf('c1', 't1'), 7, { methods: ['wallet', 'totp'], request: { id: 'req' } });
    expect(await proofs.consume(request(), context)).toBe(false);
    expect(stepUp.consume).toHaveBeenCalledTimes(1);
    expect(log.records.map((trace) => [trace.outcome, trace.fields.state, trace.fields.code])).toEqual([['ok', 'consumed', undefined], ['info', 'refused', 'NO_PROOF']]);
    expect(JSON.stringify(log.records)).not.toContain('p1');
  });

  it('refuses (false, nothing spent) a proof stashed for another participant, a missing proof, a missing step-up port, an invalid proof, a port that throws', async () => {
    const wrong = build();
    wrong.proofs.stash('u1', { ...proof, participantId: 'u:8' });
    expect(await wrong.proofs.consume(request(), context)).toBe(false);
    expect(wrong.stepUp.consume).not.toHaveBeenCalled();
    expect(await build().proofs.consume(request(), context)).toBe(false);
    const none = build(null);
    none.proofs.stash('u1', proof);
    expect(await none.proofs.consume(request(), context)).toBe(false);
    const invalid = build({ consume: jest.fn(async () => false) });
    invalid.proofs.stash('u1', proof);
    expect(await invalid.proofs.consume(request(), context)).toBe(false);
    expect(invalid.log.records[0].fields.code).toBe('INVALID_PROOF');
    const throwing = build({ consume: jest.fn(async () => { throw new Error('port down'); }) });
    throwing.proofs.stash('u1', proof);
    expect(await throwing.proofs.consume(request(), context)).toBe(false);
  });

  it('a proof sent for the ticket of ANOTHER conversation with the same ticket id is refused and never spent (the id alone is only unique per conversation)', async () => {
    const { proofs, stepUp, log } = build();
    proofs.stash('u1', proof);
    expect(await proofs.consume(request(), { conversationId: 'c2' })).toBe(false);
    expect(stepUp.consume).not.toHaveBeenCalled();
    expect(log.records).toMatchObject([{ outcome: 'info', fields: { conversationId: 'c2', ticketId: 't1', state: 'refused', code: 'WRONG_TICKET' } }]);
    proofs.stash('u2', { ...proof, ticketId: 'other' });
    expect(await proofs.consume({ ...request(), updateRef: 'u2' }, context)).toBe(false);
    expect(stepUp.consume).not.toHaveBeenCalled();
  });

  it('a port that does not answer in time is an invalid proof (the claim of the core outlives the wait)', async () => {
    jest.useFakeTimers();
    try {
      const slow = build({ consume: jest.fn(() => new Promise<boolean>(() => undefined)) });
      slow.proofs.stash('u1', proof);
      const pending = slow.proofs.consume(request(), context);
      await jest.advanceTimersByTimeAsync(10_001);
      expect(await pending).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });

  it('the wait never outlasts the core\'s claim (ProofRequest.until): a short claim shortens it, one nearly over is not asked at all (the proof is not burnt for nothing)', async () => {
    jest.useFakeTimers();
    try {
      const slow = build({ consume: jest.fn(() => new Promise<boolean>(() => undefined)) });
      slow.proofs.stash('u1', proof);
      const pending = slow.proofs.consume({ ...request(), until: Date.now() + 3000 }, context);
      await jest.advanceTimersByTimeAsync(2001);
      expect(await pending).toBe(false);
      const late = build();
      late.proofs.stash('u1', proof);
      expect(await late.proofs.consume({ ...request(), until: Date.now() + 500 }, context)).toBe(false);
      expect(late.stepUp.consume).not.toHaveBeenCalled();
      expect(late.log.records[0].fields.code).toBe('CLAIM_EXPIRED');
    } finally {
      jest.useRealTimers();
    }
  });

  it('clear() forgets a proof, and the table is bounded', () => {
    const { proofs } = build();
    proofs.stash('u1', proof);
    proofs.clear('u1');
    expect((proofs as unknown as { pending: Map<string, unknown> }).pending.size).toBe(0);
    for (let at = 0; at < 1000; at += 1) expect(proofs.stash(`r${at}`, proof)).toBe(true);
    expect(proofs.stash('overflow', proof)).toBe(false);
  });
});

describe('withProofHandler', () => {
  it('adds the module\'s consumeProof when the app has none, and keeps the app\'s own', async () => {
    const consume = jest.fn(async () => true);
    const added = withProofHandler(undefined, () => ({ consume }) as never);
    expect(await added.consumeProof?.({ ticketId: 't', updateRef: 'u', participantId: 'p', until: 1 }, { conversationId: 'c' })).toBe(true);
    const own = { consumeProof: async () => false, checkAnswer: async () => ({ type: 'allow' as const }) };
    expect(withProofHandler(own, () => ({ consume }) as never)).toBe(own);
    const withOthers = withProofHandler({ checkAnswer: own.checkAnswer }, () => ({ consume }) as never);
    expect(withOthers.checkAnswer).toBe(own.checkAnswer);
    expect(typeof withOthers.consumeProof).toBe('function');
  });
});

describe('the error boundary', () => {
  const run = (error: unknown) => lastValueFrom(new ConversationTicketErrorInterceptor().intercept({} as ExecutionContext, { handle: () => throwError(() => error) } as CallHandler)).catch((caught: unknown) => caught);

  it('turns a ConversationTicketError into its HTTP form (status, code, details), passes an HTTP error through, and hides anything else behind INTERNAL', async () => {
    const http = (await run(new ConversationTicketError('STEP_UP_REQUIRED', { methods: ['wallet'], purpose: 'p' }))) as ConversationTicketHttpException;
    expect([http.getStatus(), http.code, http.getResponse()]).toEqual([403, 'STEP_UP_REQUIRED', { methods: ['wallet'], purpose: 'p', message: 'A recent proof of identity is required' }]);
    const plain = (await run(new ConversationTicketError('NOT_FOUND'))) as ConversationTicketHttpException;
    expect([plain.getStatus(), plain.getResponse()]).toEqual([404, 'Not found']);
    const other = new HttpException('too many', 429);
    expect(await run(other)).toBe(other);
    const hidden = (await run(Object.assign(new Error('SELECT * FROM t WHERE token = 1'), { code: 'SQLITE_ERROR' }))) as ConversationTicketHttpException;
    expect([hidden.getStatus(), hidden.code, hidden.getResponse()]).toEqual([500, 'INTERNAL', 'Internal error']);
  });

  it('safeErrorCode gives a class and a short driver code, never a message', () => {
    expect(safeErrorCode(Object.assign(new TypeError('secret'), { code: 'SQLITE_BUSY' }))).toBe('TypeError:SQLITE_BUSY');
    expect(safeErrorCode(Object.assign(new Error('x'), { code: 'has a space' }))).toBe('Error');
    expect(safeErrorCode('boom')).toBe('error');
  });
});
