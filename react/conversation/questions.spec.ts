/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The logic of the question modal and of its API, with no DOM: texts, countdown, the step-up flow, what the view decides, the calls and the labels.
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { CONVERSATION_ERROR_CODES, type ConversationApiError, type ConversationTicketDto } from './types/conversationTypes';
import { answerWithStepUp, stepUpRequestOf } from './pure/stepUp';
import { fillParams, formatCountdown, renderText, secondsLeft } from './pure/text';
import { errorLabelKey, URGENT_SECONDS, viewOf } from './pure/ticketView';
import { conversationStepUpHandler, registerConversationStepUp } from './hooks/stepUpRegistry';

const gets: string[] = [];
const posts: Array<{ url: string; body: unknown }> = [];
type Settle = { then: (cb: (value: unknown) => void) => Settle; fail: (cb: (payload: unknown) => void) => Settle; error: (cb: (payload: unknown) => void) => Settle; notAuthorized: (cb: (payload: unknown) => void) => Settle };
let outcome: { ok?: unknown; fail?: unknown } = { ok: [] };
const settle = (): Settle => {
  const result: Settle = {
    then: (cb) => (outcome.fail === undefined && cb(outcome.ok), result),
    fail: (cb) => (outcome.fail !== undefined && cb(outcome.fail), result),
    error: () => result,
    notAuthorized: () => result,
  };
  return result;
};
vi.mock('../common/core/http/HttpService', () => ({ httpService: { get: (url: string) => (gets.push(url), settle()), post: (url: string, body: unknown) => (posts.push({ url, body }), settle()) } }));
vi.mock('../common/services/ConfigurationService', () => ({ configurationService: { getApiUrl: (module: string) => `https://hub.test/api/v1#${module}` } }));
const { conversationApi, toApiError } = await import('./services/conversationApi');

/** A question's handle (`<base64url(conversationId)>.<base64url(ticketId)>`: here `q:1` and `t1`) and the step-up purpose the server words for it. */
const HANDLE = 'cTox.dDE';
const PURPOSE = 'conversation.ticket:3:q:1:t1';

const error = (code: string, details: Record<string, unknown> | null = null): ConversationApiError => ({ code: code as ConversationApiError['code'], status: 403, details });
const ticket = (extra: Partial<ConversationTicketDto> = {}): ConversationTicketDto => ({
  id: HANDLE,
  kind: 'k',
  source: 's',
  category: 'approval',
  summary: { title: { key: 'x' }, body: null, fields: [], url: null },
  actions: [{ id: 'approve', label: { raw: 'Approve' }, style: 'primary', allowedHere: true }],
  answerableFrom: ['inapp'],
  freshProofRequired: false,
  stepUpPurpose: null,
  status: 'open',
  expiresAt: new Date(10_000_000).toISOString(),
  answeredVia: null,
  answeredAt: null,
  answeredByMe: false,
  ...extra,
});

describe('texts and countdown', () => {
  it('fills named parameters, leaves a missing one visible, renders raw and key texts, and shows a missing key as the key', () => {
    expect(fillParams('a {x} b {y}', { x: 1 })).toBe('a 1 b {y}');
    expect(fillParams('plain')).toBe('plain');
    expect(renderText({ raw: 'Deploy?' }, () => 'unused')).toBe('Deploy?');
    expect(renderText({ key: 'k', params: { n: 2 } }, (key) => `[${key}] {n}`)).toBe('[k] 2');
    expect(renderText({ key: 'missing.key' }, (key) => key)).toBe('missing.key');
    expect(renderText(null, () => 'x')).toBe('');
    expect(renderText({} as never, () => 'x')).toBe('');
  });

  it('counts down to an expiry, never negative, and formats mm:ss or h:mm:ss', () => {
    expect(secondsLeft(new Date(10_000).toISOString(), 4_000)).toBe(6);
    expect(secondsLeft(new Date(10_000).toISOString(), 99_000)).toBe(0);
    expect(secondsLeft('not a date', 0)).toBe(0);
    expect(formatCountdown(65)).toBe('01:05');
    expect(formatCountdown(3725)).toBe('1:02:05');
    expect(formatCountdown(-4)).toBe('00:00');
  });
});

describe('the step-up flow (answerWithStepUp)', () => {
  const required = error('STEP_UP_REQUIRED', { methods: ['wallet', 5, 'totp'], purpose: PURPOSE });

  it('sends the answer without a proof first; an answer that goes through never asks for one', async () => {
    const send = vi.fn(async () => undefined);
    const handler = vi.fn(async () => 'p');
    expect(await answerWithStepUp({ handle: HANDLE, fallbackPurpose: null, handler, send })).toBe('answered');
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(undefined);
    expect(handler).not.toHaveBeenCalled();
  });

  it('on STEP_UP_REQUIRED asks the handler with the server\'s methods (strings only) and purpose, then sends again with the proof', async () => {
    const send = vi.fn(async (proof?: string) => { if (!proof) throw required; });
    const handler = vi.fn(async () => 'proof-1');
    expect(await answerWithStepUp({ handle: HANDLE, fallbackPurpose: 'fallback', handler, send })).toBe('answered');
    expect(handler).toHaveBeenCalledWith({ handle: HANDLE, purpose: PURPOSE, methods: ['wallet', 'totp'] });
    expect(send.mock.calls.map(([proof]) => proof)).toEqual([undefined, 'proof-1']);
  });

  it('uses the ticket\'s purpose when the rejection carries none, and gives up quietly when the person cancels the step-up (nothing sent again)', async () => {
    const bare = error('STEP_UP_REQUIRED', { methods: ['wallet'] });
    const send = vi.fn(async (proof?: string) => { if (!proof) throw bare; });
    const handler = vi.fn(async () => null);
    expect(await answerWithStepUp({ handle: HANDLE, fallbackPurpose: PURPOSE, handler, send })).toBe('cancelled');
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ purpose: PURPOSE }));
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('rethrows what is not a step-up request, a missing handler, no purpose at all, and a proof that is rejected in turn (no second prompt)', async () => {
    const boom = error('ALREADY_ANSWERED');
    await expect(answerWithStepUp({ handle: HANDLE, fallbackPurpose: null, handler: vi.fn(), send: async () => { throw boom; } })).rejects.toBe(boom);
    await expect(answerWithStepUp({ handle: HANDLE, fallbackPurpose: null, handler: null, send: async () => { throw required; } })).rejects.toBe(required);
    const noPurpose = error('STEP_UP_REQUIRED', { methods: [] });
    await expect(answerWithStepUp({ handle: HANDLE, fallbackPurpose: null, handler: vi.fn(), send: async () => { throw noPurpose; } })).rejects.toBe(noPurpose);
    const handler = vi.fn(async () => 'bad');
    const send = vi.fn(async () => { throw required; });
    await expect(answerWithStepUp({ handle: HANDLE, fallbackPurpose: null, handler, send })).rejects.toBe(required);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('a proof the caller already holds is sent at once and a rejection is not retried through the handler', async () => {
    const handler = vi.fn(async () => 'other');
    const send = vi.fn(async () => { throw required; });
    await expect(answerWithStepUp({ handle: HANDLE, fallbackPurpose: 'p', proof: 'mine', handler, send })).rejects.toBe(required);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith('mine');
    expect(handler).not.toHaveBeenCalled();
  });

  it('stepUpRequestOf reads only a STEP_UP_REQUIRED failure', () => {
    expect(stepUpRequestOf(required)).toEqual({ methods: ['wallet', 'totp'], purpose: PURPOSE });
    expect(stepUpRequestOf(error('STEP_UP_REQUIRED'))).toEqual({ methods: [], purpose: null });
    expect(stepUpRequestOf(error('EXPIRED'))).toBeNull();
    expect(stepUpRequestOf(null)).toBeNull();
    expect(stepUpRequestOf(new Error('x'))).toBeNull();
  });

  it('the app registers its step-up UI once; the last registration wins and null removes it', () => {
    expect(conversationStepUpHandler()).toBeNull();
    const first = async () => 'a';
    const second = async () => 'b';
    registerConversationStepUp(first);
    registerConversationStepUp(second);
    expect(conversationStepUpHandler()).toBe(second);
    registerConversationStepUp(null);
    expect(conversationStepUpHandler()).toBeNull();
  });
});

describe('what the view decides (viewOf)', () => {
  const NOW = 10_000_000 - 120_000;

  it('is open while the ticket is open and not past its expiry, with the urgent threshold at one minute', () => {
    expect(viewOf(ticket(), NOW, true)).toMatchObject({ open: true, secondsLeft: 120, urgent: false, stepUpMissing: false, hasForeignAction: false });
    expect(viewOf(ticket(), 10_000_000 - (URGENT_SECONDS - 1) * 1000, true).urgent).toBe(true);
    expect(viewOf(ticket(), 10_000_000 - URGENT_SECONDS * 1000, true).urgent).toBe(false);
  });

  it('is closed once answered, cancelled or expired, and an open ticket past its expiry shows the expired outcome', () => {
    expect(viewOf(ticket({ status: 'answered' }), NOW, true)).toMatchObject({ open: false, outcomeKey: 'conversation.ticket.outcome.answered' });
    expect(viewOf(ticket({ status: 'cancelled' }), NOW, true).outcomeKey).toBe('conversation.ticket.outcome.cancelled');
    expect(viewOf(ticket(), 10_000_001, true)).toMatchObject({ open: false, secondsLeft: 0, outcomeKey: 'conversation.ticket.outcome.expired' });
  });

  it('needs a registered step-up UI for a freshProof question, and notices an action the in-app channel may not answer', () => {
    expect(viewOf(ticket({ freshProofRequired: true }), NOW, false).stepUpMissing).toBe(true);
    expect(viewOf(ticket({ freshProofRequired: true }), NOW, true).stepUpMissing).toBe(false);
    expect(viewOf(ticket({ freshProofRequired: false }), NOW, false).stepUpMissing).toBe(false);
    expect(viewOf(ticket({ actions: [{ id: 'a', label: { raw: 'A' }, style: 'neutral', allowedHere: false }] }), NOW, true).hasForeignAction).toBe(true);
  });
});

describe('the calls', () => {
  it('lists the open questions, reads one (id encoded) and answers with the action, the proof and the surface only when given', async () => {
    outcome = { ok: [] };
    await conversationApi.tickets();
    await conversationApi.ticket('a/b c');
    await conversationApi.ticket(HANDLE);
    await conversationApi.answer(HANDLE, 'approve');
    await conversationApi.answer(HANDLE, 'deny', 'proof-1', 'quest');
    await conversationApi.answer('a/b c', 'approve', '', undefined);
    // The handle goes to the path as it is (its alphabet needs no escaping), whatever the ticket id behind it.
    expect(gets).toEqual(['https://hub.test/api/v1#conversation/conversation/me/tickets?open=1', 'https://hub.test/api/v1#conversation/conversation/me/tickets/a%2Fb%20c', `https://hub.test/api/v1#conversation/conversation/me/tickets/${HANDLE}`]);
    expect(posts).toStrictEqual([
      { url: `https://hub.test/api/v1#conversation/conversation/me/tickets/${HANDLE}/answer`, body: { actionId: 'approve' } },
      { url: `https://hub.test/api/v1#conversation/conversation/me/tickets/${HANDLE}/answer`, body: { actionId: 'deny', stepUpProof: 'proof-1', surface: 'quest' } },
      { url: 'https://hub.test/api/v1#conversation/conversation/me/tickets/a%2Fb%20c/answer', body: { actionId: 'approve' } },
    ]);
  });

  it('turns an HTTP failure into { code, status, details }, a code the module does not know into UNKNOWN', async () => {
    outcome = { fail: { code: 'STEP_UP_REQUIRED', statusCode: 403, raw: { details: { methods: ['wallet'], purpose: 'p' } } } };
    await expect(conversationApi.answer(HANDLE, 'approve')).rejects.toEqual({ code: 'STEP_UP_REQUIRED', status: 403, details: { methods: ['wallet'], purpose: 'p' } });
    expect(toApiError({ code: 'WHATEVER', statusCode: 418 })).toEqual({ code: 'UNKNOWN', status: 418, details: null });
    expect(toApiError(undefined)).toEqual({ code: 'UNKNOWN', status: 0, details: null });
    expect(toApiError({ code: 'EXPIRED', raw: { details: 'text' } }).details).toBeNull();
    outcome = { ok: [] };
  });
});

describe('labels', () => {
  const read = (lang: string) => JSON.parse(readFileSync(join(__dirname, 'locales', `locales.${lang}.json`), 'utf8')) as Record<string, string>;

  it('every error code, the unknown one, every outcome and every key the modal reads has a label in both languages', () => {
    for (const lang of ['en', 'fr']) {
      const labels = read(lang);
      for (const code of [...CONVERSATION_ERROR_CODES, 'UNKNOWN']) expect(labels[`conversation.ticket.error.${code}`], `${lang} ${code}`).toBeTruthy();
      for (const status of ['answered', 'expired', 'cancelled']) expect(labels[`conversation.ticket.outcome.${status}`], `${lang} ${status}`).toBeTruthy();
      for (const key of ['close', 'expiresIn', 'freshProof', 'stepUpUnavailable', 'answerElsewhere', 'sending']) expect(labels[`conversation.ticket.modal.${key}`], `${lang} ${key}`).toBeTruthy();
      for (const key of ['empty', 'open']) expect(labels[`conversation.ticket.list.${key}`], `${lang} ${key}`).toBeTruthy();
    }
  });

  it('errorLabelKey maps a known code to its label and anything else to the generic one', () => {
    expect(errorLabelKey('EXPIRED')).toBe('conversation.ticket.error.EXPIRED');
    expect(errorLabelKey('UNKNOWN')).toBe('conversation.ticket.error.UNKNOWN');
    expect(errorLabelKey('SOMETHING_ELSE')).toBe('conversation.ticket.error.UNKNOWN');
  });
});
