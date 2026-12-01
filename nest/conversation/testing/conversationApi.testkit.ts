/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The conformance suite of `ConversationApi` and of the CX0 routes (box, admin), on the whole module booted by the app harness (`conversationApp.testkit.ts`):
// notices (one, many, administrators only), questions (a kind bound to ONE source, the gate, the outcome, cancel by its source only, the box entry that never
// carries the summary), `forgetUser` (every table), the box routes (`inbox`, `notices/:id`, `notices/read`: the person's rows only, the same 404 for a
// stranger), the preferences of CX0 (routing, in-app display) and the admin routes (an ACTIVE administrator only). An app may run it again on its engines.
// The fixes of the CX0 review: a gated kind keeps its gate even asked in process, a question needs a gate (`GATE_REQUIRED`) and offers actions only, `getTicket`
// reads the API's questions only, a failing administrators' listing is never « nobody », the admin switch-off writes no row for an inactive account, a re-ask
// registers nobody, and the erasure of a question's only account hands its handler what the question owed (`cancelled`, or the pending outcome).

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import { VccTicketEntity } from '../core/kits/nest';
import { ConvCardHandleEntity } from '../entities/ConvCardHandleEntity';
import { ConvLinkCodeEntity } from '../entities/ConvLinkCodeEntity';
import { ConvMessageRefEntity } from '../entities/ConvMessageRefEntity';
import type { Question } from '../core/types';
import type { ConversationAnswerOutcome, ConversationPendingAnswer } from '../api/apiTypes';
import { ConversationApiError } from '../api/apiTypes';
import { ConversationRegistry } from '../host/ConversationRegistry';
import { ConversationUserChannels } from '../host/ConversationUserChannels';
import { QUESTION_NOTICE_TYPE, questionConfig } from '../api/questionKeys';
import { stepUpPurposeOf } from '../ports';
import { adminSession, as, createConversationHarness, ENDPOINT, personSession, pushedEndpoints, subscribeBrowser, type ConversationHarness } from './conversationApp.testkit';
import type { HarnessDatabase } from './conversationHarness';

const SOURCE = 'test-app';
const OTHER = 'other-app';
const KIND = 'test.approval';
const OTHER_KIND = 'other.kind';
const MARKER = 'SUMMARY-MARKER-7f3a';
const ME = '/api/v1/conversation/me';
const ADMIN = '/api/v1/admin/conversation';
const PERSON = 1;
const STRANGER = 2;
const ADMIN_ID = 3;

const notice = (extra: Record<string, unknown> = {}) => ({ noticeType: 'test.event', source: SOURCE, category: 'info' as const, title: { raw: 'Hello' }, ...extra });

export function question(correlationId: string, extra: Partial<Question> = {}): Question {
  return {
    kind: KIND,
    source: SOURCE,
    correlationId,
    category: 'approval',
    summary: { title: { raw: `Deploy ${MARKER}` }, fields: [{ label: { raw: 'Tool' }, value: 'deploy' }], url: '/approvals' },
    actions: [
      { id: 'approve', label: { raw: 'Approve' }, style: 'primary' },
      { id: 'deny', label: { raw: 'Deny' }, style: 'danger' },
    ],
    expiresAt: Date.now() + 300_000,
    answerableFrom: ['inapp'],
    ...extra,
  };
}

/** Polls `predicate` (the core hands outcomes over in its own cycle) up to `ms`. */
export async function until(predicate: () => boolean | Promise<boolean>, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await predicate())) {
    if (Date.now() > end) throw new Error('condition not met in time');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

async function expectCode(promise: Promise<unknown>, code: string): Promise<void> {
  await expect(promise).rejects.toMatchObject({ code });
}

/** The public handle of a ticket of the kit (what `ask` returns for `q`). */
const handleOf = (conversationId: string, ticketId = 'q'): string => `${Buffer.from(conversationId).toString('base64url')}.${Buffer.from(ticketId).toString('base64url')}`;

interface Recorded {
  checks: ConversationPendingAnswer[];
  applies: ConversationPendingAnswer[];
  outcomes: ConversationAnswerOutcome[];
  refuse: string | null;
  /** The handler throws for the outcome of this correlation id (the core keeps it pending), counting its attempts in `failed`. */
  failOutcome: string | null;
  failed: number;
}

function bindTestKind(h: ConversationHarness, recorded: Recorded): () => void {
  const handler = (outcome: ConversationAnswerOutcome): void => {
    if (outcome.correlationId === recorded.failOutcome) {
      recorded.failed += 1;
      throw new Error('handler down');
    }
    recorded.outcomes.push(outcome);
  };
  return h.api.onAnswer(KIND, handler, {
    source: SOURCE,
    gate: {
      check: async (answer) => {
        recorded.checks.push(answer);
        if (recorded.refuse !== null) throw Object.assign(new Error('refused'), { code: recorded.refuse });
      },
      apply: async (answer) => void recorded.applies.push(answer),
    },
  });
}

export function describeConversationApiConformance(name: string, database: () => HarnessDatabase): void {
  describe(`ConversationApi and the CX0 routes on ${name}`, () => {
    let h: ConversationHarness;
    const recorded: Recorded = { checks: [], applies: [], outcomes: [], refuse: null, failOutcome: null, failed: 0 };
    const answer = (handle: string, userId: number, body: Record<string, unknown> = { actionId: 'approve' }) => h.http().post(`${ME}/tickets/${handle}/answer`).set(as(personSession(userId))).send(body);

    beforeAll(async () => {
      h = await createConversationHarness({ database: database(), locales: { en: { 'conversation_questionPendingTitle': 'A question awaits you' } } });
      h.directory.add(PERSON, { name: 'Ada' }).add(STRANGER).add(ADMIN_ID, { admin: true, name: 'Root' }).add(4, { admin: true, active: false }).add(5);
      bindTestKind(h, recorded);
      h.api.onAnswer(OTHER_KIND, () => undefined, { source: OTHER });
      await subscribeBrowser(h, PERSON);
    }, 60_000);
    afterAll(async () => h?.close());
    beforeEach(() => {
      Object.assign(recorded, { checks: [], applies: [], outcomes: [], refuse: null, failOutcome: null, failed: 0 });
      h.push.executed.length = 0;
      // The exception filter of `common` logs every 4xx: the answers are what is checked here.
      jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    });
    afterEach(() => jest.restoreAllMocks());

    describe('notices', () => {
      it('notify writes the box and sends to the subscribed browser; an inactive account gets nothing', async () => {
        const report = await h.api.notify(PERSON, notice({ dedupKey: 'n-1' }));
        expect(report).toMatchObject({ userId: PERSON, inbox: 'stored', outcome: 'delivered' });
        expect(pushedEndpoints(h)).toEqual([ENDPOINT]);
        expect(await h.api.notify(4, notice())).toMatchObject({ inbox: 'skipped', outcome: 'inactive' });
        expect((await h.api.notifyMany([PERSON, STRANGER], notice({ dedupKey: 'n-2' }))).map((entry) => entry.outcome)).toEqual(['delivered', 'inapp_only']);
        await expectCode(h.api.notify(0, notice()), 'INVALID_INPUT');
      });

      it('a recipient the module could not handle is reported failed, never taken for an inactive account', async () => {
        jest.spyOn(h.directory, 'isActive').mockRejectedValueOnce(new Error('directory down'));
        expect(await h.api.notify(PERSON, notice({ dedupKey: 'n-failed' }))).toMatchObject({ userId: PERSON, inbox: 'failed', noticeId: null, external: [], outcome: 'failed' });
      });

      it('notifyAdmins reaches only the ACTIVE administrators, whatever the directory lists', async () => {
        h.directory.listedAdmins = [ADMIN_ID, 4, 5, PERSON];
        const reports = await h.api.notifyAdmins(notice({ category: 'security', dedupKey: 'adm-1' }));
        expect(reports.map((report) => report.userId)).toEqual([ADMIN_ID]);
        h.directory.listedAdmins = null;
        expect(h.log.of('conversation.api.notify-admins').at(-1)?.fields).toMatchObject({ listed: 4, notified: 1 });
      });

      it('notifyAdmins without a directory that lists administrators is a setup error, never a silent no-op', async () => {
        const directory = h.directory as unknown as { adminUserIds?: unknown };
        directory.adminUserIds = undefined;
        await expectCode(h.api.notifyAdmins(notice()), 'ADMIN_DIRECTORY_MISSING');
        delete directory.adminUserIds;
      });

      it('notifyAdmins: a listing that fails is never « no administrator » (ADMIN_DIRECTORY_FAILED, a violation); listed but none active is an info', async () => {
        const directory = h.directory as unknown as { adminUserIds?: () => Promise<unknown> };
        for (const failing of [async () => { throw new Error('directory down'); }, async () => 'not a list']) {
          directory.adminUserIds = failing;
          await expectCode(h.api.notifyAdmins(notice({ category: 'security' })), 'ADMIN_DIRECTORY_FAILED');
          expect(h.log.of('conversation.api.notify-admins').at(-1)).toMatchObject({ outcome: 'violation', fields: { code: 'ADMIN_DIRECTORY_FAILED' } });
        }
        delete directory.adminUserIds;
        h.directory.listedAdmins = [4, 5];
        expect(await h.api.notifyAdmins(notice({ category: 'security' }))).toEqual([]);
        h.directory.listedAdmins = null;
        expect(h.log.of('conversation.api.notify-admins').at(-1)).toMatchObject({ outcome: 'info', fields: { listed: 2, notified: 0, code: 'NO_ACTIVE_ADMIN' } });
      });
    });

    describe('questions', () => {
      it('refuses a kind that is not bound, or bound to another source, an inactive audience and a malformed question', async () => {
        await expectCode(h.api.ask(PERSON, question('q-0', { kind: 'nobody.kind' })), 'UNKNOWN_QUESTION_KIND');
        await expectCode(h.api.ask(PERSON, question('q-0', { kind: OTHER_KIND })), 'UNKNOWN_QUESTION_KIND');
        await expectCode(h.api.ask(PERSON, question('q-0', { source: OTHER })), 'UNKNOWN_QUESTION_KIND');
        await expectCode(h.api.ask([4, 99], question('q-0')), 'NO_RECIPIENT');
        await expectCode(h.api.ask(PERSON, question('q-0', { actions: [] })), 'INVALID_QUESTION');
        await expectCode(h.api.ask(PERSON, question('q-0', { summary: { title: { raw: 't' }, fields: [], url: '/.//evil.example' } })), 'INVALID_QUESTION');
        await expectCode(h.api.ask([], question('q-0')), 'INVALID_QUESTION');
      });

      it('opens the question for its active recipients: a handle, the live event, a box entry and a push WITHOUT the summary', async () => {
        const ticket = await h.api.ask([PERSON, 4], question('q-1'));
        expect(ticket).toMatchObject({ kind: KIND, source: SOURCE, correlationId: 'q-1', status: 'open', recipients: [PERSON] });
        await h.idle();
        expect(h.stream.of('conversation.tickets', PERSON)).toContainEqual({ type: 'ticket.opened', id: ticket.id });
        const box = await h.http().get(`${ME}/notices?unread=1`).set(as(personSession(PERSON)));
        const entry = box.body.notices.find((item: { noticeType: string }) => item.noticeType === QUESTION_NOTICE_TYPE);
        expect(entry).toMatchObject({ title: { key: 'conversation_questionPendingTitle' }, url: '/approvals', data: { ticket: ticket.id } });
        expect(JSON.stringify(box.body)).not.toContain(MARKER);
        expect(pushedEndpoints(h)).toEqual([ENDPOINT]);
        expect(JSON.stringify(h.push.executed)).not.toContain(MARKER);
        expect(JSON.stringify(h.push.executed)).toContain('A question awaits you');
        expect(await h.api.getTicket(ticket.id)).toMatchObject({ id: ticket.id, status: 'open' });
        expect((await h.api.ask(PERSON, question('q-1'))).id).toBe(ticket.id);
      });

      it('an answer goes through the gate of its kind, then the outcome reaches its handler once; a stranger gets the 404', async () => {
        const ticket = await h.api.ask(PERSON, question('q-2'));
        expect((await answer(ticket.id, STRANGER)).status).toBe(404);
        const res = await answer(ticket.id, PERSON);
        expect(res.status).toBe(200);
        expect(recorded.checks).toHaveLength(1);
        expect(recorded.applies).toEqual([expect.objectContaining({ ticketId: ticket.id, kind: KIND, source: SOURCE, correlationId: 'q-2', actionId: 'approve', via: 'inapp', answeredBy: PERSON, freshProof: false })]);
        await until(() => recorded.outcomes.length === 1);
        expect(recorded.outcomes[0]).toMatchObject({ ticketId: ticket.id, status: 'answered', actionId: 'approve', answeredBy: PERSON });
        await h.idle();
        expect(h.stream.of('conversation.tickets', PERSON)).toContainEqual(expect.objectContaining({ type: 'ticket.closed', id: ticket.id }));
      });

      it('a gate that refuses leaves the question open with its code; nothing is applied', async () => {
        const ticket = await h.api.ask(PERSON, question('q-3'));
        recorded.refuse = 'approval_closed';
        const res = await answer(ticket.id, PERSON);
        expect([res.status, res.body.code, res.body.details?.reason ?? res.body.raw?.details?.reason]).toEqual([409, 'ANSWER_REFUSED', 'APPROVAL_CLOSED']);
        expect(recorded.applies).toHaveLength(0);
        expect((await h.api.getTicket(ticket.id))?.status).toBe('open');
      });

      it('a fresh-proof question takes the proof of THIS person for THIS ticket, once', async () => {
        const ticket = await h.api.ask(PERSON, question('q-4', { freshProof: true }));
        const first = await answer(ticket.id, PERSON);
        expect(first.status).toBe(403);
        const proof = h.stepUp.issue(PERSON, stepUpPurposeOf(ticket.conversationId, 'q'));
        expect((await answer(ticket.id, PERSON, { actionId: 'deny', stepUpProof: proof })).status).toBe(200);
        expect(recorded.applies).toEqual([expect.objectContaining({ actionId: 'deny', freshProof: true })]);
      });

      it('never routes an answer nor an outcome to a handler of another source (the ticket\'s own facts decide, never the request)', async () => {
        const registry = h.get(ConversationRegistry);
        for (const [conversationId, q] of [[`q:${OTHER}:forged-1`, question('forged-1')], [`q:${SOURCE}:forged-2`, question('forged-2', { kind: OTHER_KIND })]] as const) {
          await registry.open(questionConfig(conversationId, [`u:${PERSON}`]), { userIds: [PERSON] });
          await registry.ask(conversationId, { type: 'ask', t: Date.now(), ticketId: 'q', question: q, recipients: [`u:${PERSON}`], fallbackReplies: {}, gate: { timeoutMs: 30_000 } });
          const res = await answer(`${Buffer.from(conversationId).toString('base64url')}.${Buffer.from('q').toString('base64url')}`, PERSON);
          expect([res.status, res.body.code]).toEqual([409, 'ANSWER_REFUSED']);
        }
        expect([recorded.checks.length, recorded.applies.length, recorded.outcomes.length]).toEqual([0, 0, 0]);
        expect(h.log.of('conversation.api.answer').map((record) => record.fields.code)).toContain('NO_HANDLER');
      });

      it('cancel withdraws only the question of the SAME source: another source naming the same correlation id cancels nothing', async () => {
        const ticket = await h.api.ask(PERSON, question('q-5'));
        expect(await h.api.cancel(OTHER, 'q-5', 'withdrawn')).toBe(false);
        expect((await h.api.getTicket(ticket.id))?.status).toBe('open');
        await expectCode(h.api.cancel(SOURCE, 'q-5', 'not a code!'), 'INVALID_INPUT');
        expect(await h.api.cancel(SOURCE, 'q-5', 'withdrawn')).toBe(true);
        await until(() => recorded.outcomes.some((outcome) => outcome.ticketId === ticket.id));
        expect(recorded.outcomes.find((outcome) => outcome.ticketId === ticket.id)).toMatchObject({ status: 'cancelled', actionId: null });
        expect(await h.api.cancel(SOURCE, 'q-5', 'withdrawn')).toBe(false);
      });

      it('an approval or security question needs a gate on its kind (GATE_REQUIRED) and offers actions only (no free text); nothing is opened', async () => {
        const unbind = h.api.onAnswer('test.ungated', () => undefined, { source: SOURCE });
        await expectCode(h.api.ask(PERSON, question('ungated-1', { kind: 'test.ungated' })), 'GATE_REQUIRED');
        await expectCode(h.api.ask(PERSON, question('ungated-2', { kind: 'test.ungated', category: 'security' })), 'GATE_REQUIRED');
        expect(h.log.of('conversation.api.ask').at(-1)?.fields).toMatchObject({ code: 'GATE_REQUIRED' });
        unbind();
        await expect(h.api.ask(PERSON, question('free-1', { allowFreeText: true }))).rejects.toMatchObject({ code: 'INVALID_QUESTION', field: 'allowFreeText' });
        const opened = await h.dataSource.getRepository(VccTicketEntity).count({ where: [{ conversationId: `q:${SOURCE}:ungated-1` }, { conversationId: `q:${SOURCE}:ungated-2` }, { conversationId: `q:${SOURCE}:free-1` }] });
        expect(opened).toBe(0);
      });

      it('a question of a gated kind asked in process WITHOUT its gate still goes through it: the registry sets the binding\'s gate', async () => {
        const conversationId = `q:${SOURCE}:bypass-1`;
        const registry = h.get(ConversationRegistry);
        await registry.open(questionConfig(conversationId, [`u:${PERSON}`]), { userIds: [PERSON] });
        await registry.ask(conversationId, { type: 'ask', t: Date.now(), ticketId: 'q', question: question('bypass-1'), recipients: [`u:${PERSON}`], fallbackReplies: {} });
        expect(h.log.of('conversation.registry').at(-1)).toMatchObject({ outcome: 'info', fields: { code: 'GATE_ADDED' } });
        recorded.refuse = 'approval_closed';
        const refused = await answer(handleOf(conversationId), PERSON);
        expect([refused.status, refused.body.code]).toEqual([409, 'ANSWER_REFUSED']);
        recorded.refuse = null;
        expect((await answer(handleOf(conversationId), PERSON)).status).toBe(200);
        expect([recorded.checks.length, recorded.applies.length]).toEqual([2, 1]);
        await until(() => recorded.outcomes.length === 1);
        expect(recorded.outcomes[0]).toMatchObject({ correlationId: 'bypass-1', status: 'answered', actionId: 'approve' });
      });

      it('asking again returns the asked ticket and registers nobody else: other recipients are never added to an asked question', async () => {
        const first = await h.api.ask(PERSON, question('reask-1'));
        const again = await h.api.ask([PERSON, 5], question('reask-1'));
        expect(again).toMatchObject({ id: first.id, recipients: [PERSON] });
        expect(await h.get(ConversationRegistry).accountsOf(first.conversationId)).toEqual([PERSON]);
        expect(h.log.of('conversation.api.ask').at(-1)?.fields).toMatchObject({ existing: true });
      });

      it('getTicket reads the questions of the API only (a q: conversation whose ticket is of its own source), and a module its own source only', async () => {
        const ticket = await h.api.ask(PERSON, question('get-1'));
        expect(await h.api.getTicket(ticket.id, SOURCE)).toMatchObject({ id: ticket.id, correlationId: 'get-1' });
        expect(await h.api.getTicket(ticket.id, OTHER)).toBeNull();
        const registry = h.get(ConversationRegistry);
        const other = question('get-2', { source: OTHER, kind: OTHER_KIND });
        for (const conversationId of ['msg:private-thread-1', `q:${SOURCE}:forged-get`]) {
          await registry.open(questionConfig(conversationId, [`u:${PERSON}`]), { userIds: [PERSON] });
          await registry.ask(conversationId, { type: 'ask', t: Date.now(), ticketId: 't1', question: other, recipients: [`u:${PERSON}`], fallbackReplies: {} });
          expect(await h.dataSource.getRepository(VccTicketEntity).count({ where: { conversationId } })).toBe(1);
          expect(await h.api.getTicket(handleOf(conversationId, 't1'))).toBeNull();
        }
      });

      it('a kind is bound once (KIND_TAKEN), its unbinding frees it, and an unbinding never removes a later binding', async () => {
        const unbind = h.api.onAnswer('test.once', () => undefined, { source: SOURCE });
        expect(() => h.api.onAnswer('test.once', () => undefined, { source: OTHER })).toThrow(ConversationApiError);
        unbind();
        const again = h.api.onAnswer('test.once', () => undefined, { source: OTHER });
        unbind();
        expect(() => h.api.onAnswer('test.once', () => undefined, { source: SOURCE })).toThrow(/KIND_TAKEN/);
        again();
      });
    });

    describe('the box routes', () => {
      it('inbox: the person\'s open questions and unread notices (question entries left to the questions); a stranger sees none of them', async () => {
        await h.api.ask(PERSON, question('box-1'));
        await h.api.notify(PERSON, notice({ dedupKey: 'box-n' }));
        await h.idle();
        const mine = await h.http().get(`${ME}/inbox`).set(as(personSession(PERSON)));
        expect(mine.status).toBe(200);
        expect(mine.body.tickets.map((ticket: { source: string }) => ticket.source)).toContain(SOURCE);
        expect(mine.body.notices.every((item: { noticeType: string }) => item.noticeType !== QUESTION_NOTICE_TYPE)).toBe(true);
        expect(mine.body.unread).toBe(mine.body.notices.length);
        const theirs = await h.http().get(`${ME}/inbox`).set(as(personSession(5)));
        expect(theirs.body).toEqual({ tickets: [], notices: [], unread: 0 });
        expect((await h.http().get(`${ME}/inbox`).set(as(personSession(PERSON, { isApiToken: true })))).status).toBe(401);
      });

      it('notices/:id and notices/read touch the caller\'s rows only; another person\'s id is the same 404 as an unknown one', async () => {
        const [mine] = (await h.api.notifyMany([PERSON], notice({ dedupKey: 'read-1' }))).map((report) => report.noticeId as string);
        const theirs = (await h.api.notify(STRANGER, notice({ dedupKey: 'read-2' }))).noticeId as string;
        const read = (id: string, userId: number) => h.http().get(`${ME}/notices/${id}`).set(as(personSession(userId)));
        expect((await read(mine, PERSON)).body).toMatchObject({ id: mine, read: false });
        const other = await read(theirs, PERSON);
        const unknown = await read('00000000-0000-4000-8000-000000000000', PERSON);
        expect([other.status, other.body.code]).toEqual([unknown.status, unknown.body.code]);
        expect(other.status).toBe(404);
        const bulk = await h.http().post(`${ME}/notices/read`).set(as(personSession(PERSON))).send({ ids: [mine, theirs] });
        expect([bulk.status, bulk.body.read]).toEqual([200, 1]);
        expect((await read(theirs, STRANGER)).body.read).toBe(false);
        expect((await h.http().post(`${ME}/notices/read`).set(as(personSession(PERSON))).send({ ids: ['x'] })).status).toBe(400);
        expect((await h.http().post(`${ME}/notices/read`).set(as(personSession(PERSON))).send({ all: true })).body.unread).toBe(0);
        expect((await read(theirs, STRANGER)).body.read).toBe(false);
      });
    });

    describe('preferences of CX0', () => {
      it('routing and in-app display are saved, read back and applied (a routed-off channel is skipped); an empty approval route is refused', async () => {
        const put = (body: object) => h.http().put(`${ME}/prefs`).set(as(personSession(5))).send(body);
        await subscribeBrowser(h, 5, `${ENDPOINT}-5`);
        expect((await put({ routing: { approval: [] } })).body).toMatchObject({ code: 'INVALID_INPUT' });
        const saved = await put({ routing: { info: [] }, inappDisplay: 'browser' });
        expect(saved.body).toMatchObject({ routing: { info: [] }, inappDisplay: 'browser' });
        expect((await h.api.notify(5, notice({ dedupKey: 'routed' }))).external).toEqual([expect.objectContaining({ kind: 'webpush', status: 'skipped', reason: 'ROUTED_OFF' })]);
        expect((await put({ routing: null })).body.routing).toBeNull();
        expect((await put({ inappDisplay: 'popup' })).status).toBe(400);
      });
    });

    describe('the admin routes', () => {
      const list = (user: Record<string, unknown> | null) => h.http().get(`${ADMIN}/channels`).set(as(user));

      it('admit an ACTIVE administrator only: a person, an API token, a service, a demoted administrator and no session get the same 401', async () => {
        expect((await list(adminSession(ADMIN_ID))).status).toBe(200);
        const refused = [null, personSession(PERSON), adminSession(ADMIN_ID, { isApiToken: true }), adminSession(5), adminSession(4)];
        for (const user of refused) expect((await list(user)).status).toBe(401);
        expect((await h.http().get(`${ADMIN}/channels`).set({ ...as(adminSession(ADMIN_ID)), 'x-service': '1' })).status).toBe(401);
      });

      it('list metadata only, and turn a person\'s channel off without touching her own switch; she cannot turn it back on', async () => {
        const rows = (await list(adminSession(ADMIN_ID))).body as Array<Record<string, unknown>>;
        expect(rows).toContainEqual(expect.objectContaining({ userId: PERSON, displayName: 'Ada', channel: 'webpush', enabled: true, adminDisabled: false }));
        expect(JSON.stringify(rows)).not.toContain('fcm.googleapis.com');
        const off = await h.http().patch(`${ADMIN}/users/${PERSON}/channels/webpush`).set(as(adminSession(ADMIN_ID))).send({ adminDisabled: true });
        expect(off.body).toMatchObject({ userId: PERSON, channel: 'webpush', enabled: true, adminDisabled: true });
        const back = await h.http().put(`${ME}/prefs`).set(as(personSession(PERSON))).send({ channels: { webpush: true } });
        expect([back.status, back.body.code]).toEqual([403, 'ADMIN_DISABLED']);
        expect((await h.http().patch(`${ADMIN}/users/${PERSON}/channels/nope`).set(as(adminSession(ADMIN_ID))).send({ adminDisabled: true })).status).toBe(400);
        expect((await h.http().patch(`${ADMIN}/users/${PERSON}/channels/webpush`).set(as(personSession(PERSON))).send({ adminDisabled: false })).status).toBe(401);
        await h.http().patch(`${ADMIN}/users/${PERSON}/channels/webpush`).set(as(adminSession(ADMIN_ID))).send({ adminDisabled: false });
      });

      it('never writes a row for an account that is not active: an inactive or unknown id is the same 400 as a malformed one', async () => {
        const patch = (userId: string) => h.http().patch(`${ADMIN}/users/${userId}/channels/webpush`).set(as(adminSession(ADMIN_ID))).send({ adminDisabled: true });
        const malformed = await patch('abc');
        expect(malformed.status).toBe(400);
        for (const userId of [4, 99]) {
          const res = await patch(String(userId));
          expect([res.status, res.body.code, res.body.details]).toEqual([malformed.status, malformed.body.code, malformed.body.details]);
          expect(await h.get(ConversationUserChannels).listAll(['webpush'], { userId })).toEqual([]);
        }
        expect(h.log.of('conversation.admin.channels').at(-1)).toMatchObject({ outcome: 'info', fields: { code: 'ACCOUNT_INACTIVE' } });
      });
    });

    describe('forgetUser', () => {
      it('the erasure of a question\'s only recipient hands its handler a cancelled outcome, once; a shared question stays open for the other', async () => {
        h.directory.add(6).add(7).add(8);
        const lone = await h.api.ask(6, question('erase-lone'));
        const shared = await h.api.ask([7, 8], question('erase-shared'));
        await h.idle();
        await h.api.forgetUser(6);
        expect(recorded.outcomes).toEqual([expect.objectContaining({ ticketId: lone.id, conversationId: lone.conversationId, correlationId: 'erase-lone', status: 'cancelled', actionId: null, answeredBy: null })]);
        expect(await h.api.getTicket(lone.id)).toBeNull();
        expect(h.log.of('conversation.erasure.question').at(-1)).toMatchObject({ outcome: 'ok', fields: { outcomes: 1 } });
        expect(h.log.of('conversation.api.outcome').at(-1)).toMatchObject({ outcome: 'ok', fields: { closure: 'cancelled', erased: true } });
        await h.api.forgetUser(6);
        await h.api.forgetUser(7);
        expect(recorded.outcomes).toHaveLength(1);
        expect(await h.api.getTicket(shared.id)).toMatchObject({ status: 'open', recipients: [8] });
        await h.api.forgetUser(8);
        expect(recorded.outcomes.map((outcome) => [outcome.ticketId, outcome.status])).toEqual([[lone.id, 'cancelled'], [shared.id, 'cancelled']]);
      });

      it('a closed question whose outcome the handler had not taken yet is handed over at its only recipient\'s erasure', async () => {
        h.directory.add(9);
        const ticket = await h.api.ask(9, question('erase-pending'));
        recorded.failOutcome = 'erase-pending';
        expect((await answer(ticket.id, 9)).status).toBe(200);
        await until(() => recorded.failed > 0);
        const row = await h.dataSource.getRepository(VccTicketEntity).findOneByOrFail({ conversationId: ticket.conversationId });
        expect([row.status, row.dispatchState]).toEqual(['answered', 'pending']);
        recorded.failOutcome = null;
        await h.api.forgetUser(9);
        expect(recorded.outcomes).toEqual([expect.objectContaining({ ticketId: ticket.id, status: 'answered', actionId: 'approve', answeredBy: 9 })]);
      });

      it('never hands an erased question to a handler of another source (the conversation\'s source decides)', async () => {
        h.directory.add(10);
        const conversationId = `q:${OTHER}:forged-erase`;
        const registry = h.get(ConversationRegistry);
        await registry.open(questionConfig(conversationId, ['u:10']), { userIds: [10] });
        await registry.ask(conversationId, { type: 'ask', t: Date.now(), ticketId: 'q', question: question('forged-erase'), recipients: ['u:10'], fallbackReplies: {} });
        await h.api.forgetUser(10);
        expect(recorded.outcomes).toEqual([]);
        expect(h.log.of('conversation.api.outcome').at(-1)).toMatchObject({ outcome: 'violation', fields: { code: 'NO_HANDLER', erased: true } });
        expect(await h.dataSource.getRepository(VccTicketEntity).count({ where: { conversationId } })).toBe(0);
      });

      it('erases every row of the account in the module and its lone questions, and keeps the others\' rows', async () => {
        await h.api.ask(PERSON, question('forget-1'));
        await h.api.notify(PERSON, notice({ dedupKey: 'forget-n' }));
        await h.http().put(`${ME}/prefs`).set(as(personSession(PERSON))).send({ timezone: 'Europe/Paris' });
        // A pending Telegram link code of the person (the link tables are erased too).
        await h.dataSource.getRepository(ConvLinkCodeEntity).insert({ id: randomUUID(), channel: 'telegram', instance: '1001', userId: PERSON, codeHash: 'f'.repeat(64), createdAt: Date.now(), expiresAt: Date.now() + 60_000, usedAt: null, outcome: null });
        // A card handle and a message reference of the person (where a channel showed her a question): erased with the account too.
        await h.dataSource.getRepository(ConvCardHandleEntity).insert({ id: randomUUID(), handle: 'h-forget', conversationId: `q:${SOURCE}:forget-1`, kind: 'question', cardRef: 'c', partIndex: null, channel: 'telegram', instance: '1001', userId: PERSON, accountRef: 'a', chatRef: 'c', messageRefs: '[]', expiresAt: Date.now() + 60_000, createdAt: Date.now() });
        await h.dataSource.getRepository(ConvMessageRefEntity).insert({ id: randomUUID(), channel: 'telegram', instance: '1001', ref: 'r-forget', conversationId: `q:${SOURCE}:forget-1`, subject: 'forget-1', userId: PERSON, createdAt: Date.now() });
        await h.idle();
        const tables = ['conv_notice', 'conv_user_pref', 'conv_webpush_subscription', 'conv_user_channel', 'conv_conversation_account', 'conv_delivery', 'conv_notify_target', 'conv_channel_link', 'conv_link_code', 'conv_card_handle', 'conv_message_ref'];
        // Through the entities (a Postgres schema of the harness is not on the search path of a raw query).
        const count = (table: string, where: Record<string, unknown>): Promise<number> => {
          const target = h.dataSource.entityMetadatas.find((metadata) => metadata.tableName === table)?.target as Function;
          return h.dataSource.getRepository(target).count({ where });
        };
        for (const table of ['conv_card_handle', 'conv_message_ref']) expect([table, await count(table, { userId: PERSON })]).toEqual([table, 1]);
        await h.api.forgetUser(PERSON);
        for (const table of tables) expect([table, await count(table, { userId: PERSON })]).toEqual([table, 0]);
        expect(await count('vcc_ticket', { conversationId: `q:${SOURCE}:forget-1` })).toBe(0);
        expect(await count('conv_notice', { userId: STRANGER })).toBeGreaterThan(0);
        await expectCode(h.api.forgetUser(-1), 'INVALID_INPUT');
      });
    });
  });
}
