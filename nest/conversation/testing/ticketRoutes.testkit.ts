/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The `tickets` route family end to end: the module booted with its real kit host and WASM core on a real database, driven over HTTP.
// The test plays the app: it opens the conversations (through the registry), asks the questions, provides the directory, the step-up port,
// the gate handlers and (for one test) its own human-session rule.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Injectable, Module, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getDataSourceToken, TypeOrmModule } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { CommonModule } from '../../common/CommonModule';
import { AppExceptionFilter } from '../../common/exceptions/AppExceptionFilter';
import { EventStreamService } from '../../common/event-stream/EventStreamService';
import { CronLockService } from '../../common/services/CronLockService';
import { HealthContributorRegistry } from '../../common/services/HealthContributorRegistry';
import { InstanceRoleService } from '../../common/services/InstanceRoleService';
import { ModuleConfigService } from '../../common/services/ModuleConfigService';
import { findRouteMismatches, findShadowedRoutes, findUnclassifiedWriteRoutes, routesOf } from '../../common/testing/controllerInterceptors.testkit';
import { ConversationHost, VccTicketEntity, type CoreConfig, type GateResult, type GateVerdict } from '../core/kits/nest';
import type { Question } from '../core/types';
import { CONVERSATION_ENTITIES } from '../conversationEntities';
import { ConvConversationAccountEntity } from '../entities/ConvConversationAccountEntity';
import { ConversationModule } from '../ConversationModule';
import { ConversationErasure } from '../host/ConversationErasure';
import { ConversationRegistry } from '../host/ConversationRegistry';
import { stepUpPurposeOf, type ConversationLog, type ConversationStepUp, type ConversationStepUpContext } from '../ports';
import { ConversationTicketErrorInterceptor } from '../tickets/ConversationTicketError';
import { ConversationTicketsController } from '../tickets/ConversationTicketsController';
import { ConversationHumanSessionInterceptor } from '../tickets/humanSession';
import { encodeTicketHandle } from '../tickets/ticketHandle';
import { ConversationAnswerProofs } from '../tickets/ConversationAnswerProofs';
import { standardHumanSessionUserId, type ConversationHumanSession, type ConversationRequest } from '../tickets/ticketPorts';
import { MemoryLog, openDatabase, TEST_MASTER_KEY, type HarnessDatabase, type OpenDatabase } from './conversationHarness';

const BASE = '/api/v1/conversation/me/tickets';
const HOUR = 3_600_000;

/** What the test app's gate handlers answer (reset before each test). */
const gate = { verdict: { type: 'allow' } as GateVerdict, result: { type: 'applied' } as GateResult, applied: 0, checked: 0 };

@Injectable()
class Directory {
  static active = new Set([7, 8, 9]);
  async isActive(id: number): Promise<boolean> { return Directory.active.has(id); }
  async isAdmin(): Promise<boolean> { return false; }
}

/** A step-up port that accepts the proofs in `valid` once (a proof of `consumed` is spent). */
@Injectable()
class StepUp implements ConversationStepUp {
  static valid = new Set<string>();
  static calls: Array<{ proofId: string; purpose: string; userId: number; context?: ConversationStepUpContext }> = [];
  async methods(): Promise<string[]> { return ['wallet', 'email']; }
  async consume(proofId: string, purpose: string, userId: number, context?: ConversationStepUpContext): Promise<boolean> {
    StepUp.calls.push({ proofId, purpose, userId, context });
    return StepUp.valid.delete(`${proofId}|${purpose}|${userId}`);
  }
}

@Injectable()
class AppLog implements ConversationLog {
  static log = new MemoryLog();
  trace(check: string, outcome: 'ok' | 'violation' | 'info', fields?: Record<string, string | number | boolean>): void { AppLog.log.trace(check, outcome, fields); }
}

@Injectable()
class Handlers {
  async checkAnswer(): Promise<GateVerdict> { gate.checked += 1; return gate.verdict; }
  async applyAnswer(): Promise<GateResult> { gate.applied += 1; return gate.result; }
  async dispatchOutcome(): Promise<boolean> { return true; }
  notifyTicket(): void {}
}

/** The app's rule for a desktop flavour: a `local-trust` principal with an id AND the interface session header. Everything else: the standard rule. */
@Injectable()
class DesktopHumanSession implements ConversationHumanSession {
  userIdOf(req: ConversationRequest): number | null {
    const user = req.user;
    if (user?.kind === 'local-trust' && typeof user.id === 'number' && user.id > 0 && req.headers?.['x-local-session'] === 'anchored') return user.id;
    return standardHumanSessionUserId(req);
  }
}

/** `common`'s live stream, recorded (or failing on demand). */
const stream = { published: [] as Array<{ topic: string; event: { type: string; id?: string | number; data?: unknown }; audience: { userId?: number } }>, failing: false };
const fakeStream = {
  publish(topic: string, event: { type: string; id?: string | number; data?: unknown }, audience: { userId?: number }): void {
    if (stream.failing) throw new Error('stream down');
    stream.published.push({ topic, event, audience });
  },
};

@Module({ providers: [{ provide: ModuleConfigService, useValue: { register: () => undefined, getResolvedValue: () => undefined } }, { provide: CronLockService, useValue: { runIfDue: async () => true } }, { provide: InstanceRoleService, useValue: { isWorker: () => false } }, { provide: EventStreamService, useValue: fakeStream }, HealthContributorRegistry], exports: [ModuleConfigService, CronLockService, InstanceRoleService, EventStreamService, HealthContributorRegistry] })
class FakeCommonModule {}

const session = { id: 7, admin: false, kind: 'user', isHumanSession: true };
const as = (user: Record<string, unknown> | null): Record<string, string> => (user === null ? {} : { 'x-user': JSON.stringify(user) });

interface Booted {
  app: INestApplication;
  host: ConversationHost;
  registry: ConversationRegistry;
  close(): Promise<void>;
}

async function boot(database: OpenDatabase, schema: HarnessDatabase, tickets: unknown): Promise<Booted> {
  process.env.CRYPT_DB_MASTER_KEY = TEST_MASTER_KEY;
  const options = database.dataSource.options as unknown as { url?: string; schema?: string };
  const connection = schema.type === 'sqlite' ? { type: 'better-sqlite3' as const, database: ':memory:' } : { type: 'postgres' as const, url: options.url, schema: options.schema };
  const module = await Test.createTestingModule({
    imports: [
      TypeOrmModule.forRoot({ ...connection, entities: CONVERSATION_ENTITIES, synchronize: true } as never),
      ConversationModule.forRoot({ background: false, directory: Directory, ports: { stepUp: StepUp, log: AppLog }, handlers: Handlers, routes: { tickets: tickets as never } }),
    ],
  })
    .overrideModule(CommonModule)
    .useModule(FakeCommonModule)
    .compile();
  const app = module.createNestApplication();
  app.useGlobalFilters(new AppExceptionFilter({ safeNotify: () => undefined } as never));
  app.use((req: { headers: Record<string, string | undefined>; user?: unknown; servicePrincipal?: unknown }, _res: unknown, next: () => void) => {
    if (req.headers['x-user']) req.user = JSON.parse(req.headers['x-user']);
    if (req.headers['x-service']) req.servicePrincipal = {};
    next();
  });
  await app.init();
  await app.listen(0);
  return { app, host: app.get(ConversationHost, { strict: false }), registry: app.get(ConversationRegistry, { strict: false }), close: () => app.close() };
}

interface AskOptions {
  users?: number[];
  /** The ticket id (default: a fresh UUID): the same id may be asked in two conversations. */
  ticketId?: string;
  /** The question's body text (default: `Deploy build 42?`). */
  body?: string;
  freshProof?: boolean;
  gated?: boolean;
  answerableFrom?: string[];
  expiresInMs?: number;
}

export function describeTicketRoutes(name: string, database: () => HarnessDatabase): void {
  describe(`the tickets routes of the conversation module on ${name}`, () => {
    let harness: OpenDatabase;
    let booted: Booted;
    const http = () => request(booted.app.getHttpServer());

    /** Where each ticket lives and its public handle, by ticket id (the tests that reuse an id pass handles explicitly). */
    const known = new Map<string, { conversationId: string; handle: string }>();
    const h = (ticketOrHandle: string): string => known.get(ticketOrHandle)?.handle ?? ticketOrHandle;
    const purposeOf = (ticketId: string): string => stepUpPurposeOf(known.get(ticketId)?.conversationId ?? '?', ticketId);

    /** The app asks a question to these users (each a participant `u:<id>`) through the registry; returns where the ticket lives and its handle. */
    async function ask(options: AskOptions = {}): Promise<{ conversationId: string; ticketId: string; handle: string }> {
      const users = options.users ?? [7];
      const conversationId = `q:test:${randomUUID()}`;
      const ticketId = options.ticketId ?? randomUUID();
      const config: CoreConfig = {
        conversation: {
          id: conversationId,
          kind: 'ticket',
          participants: users.map((id) => ({ id: `u:${id}`, kind: 'human', names: [`user ${id}`], aliases: [], roles: [] })),
          policy: { agentsReply: false, receiptsVisible: false, write: { type: 'participants' } },
        },
      };
      await booted.registry.open(config, { userIds: users });
      const handle = encodeTicketHandle({ conversationId, ticketId });
      known.set(ticketId, { conversationId, handle });
      const question: Question = {
        kind: 'test.approval',
        source: 'test',
        correlationId: ticketId,
        category: 'approval',
        summary: { title: { key: 'test.title', params: { n: 1 } }, body: { raw: options.body ?? 'Deploy build 42?' }, fields: [{ label: { raw: 'Target' }, value: 'production' }] },
        actions: [
          { id: 'approve', label: { raw: 'Approve' }, style: 'primary' },
          { id: 'deny', label: { raw: 'Deny' }, style: 'danger' },
        ],
        expiresAt: Date.now() + (options.expiresInMs ?? HOUR),
        ...(options.freshProof ? { freshProof: true } : {}),
        ...(options.answerableFrom ? { answerableFrom: options.answerableFrom } : {}),
      };
      await booted.registry.ask(conversationId, { type: 'ask', t: Date.now(), ticketId, question, recipients: users.map((id) => `u:${id}`), fallbackReplies: {}, ...(options.gated ? { gate: { timeoutMs: 5000 } } : {}) });
      return { conversationId, ticketId, handle };
    }

    const answer = (ticket: string, body: Record<string, unknown>, user: Record<string, unknown> | null = session) => http().post(`${BASE}/${h(ticket)}/answer`).set(as(user)).send(body);
    const read = (ticket: string, user: Record<string, unknown> | null = session) => http().get(`${BASE}/${h(ticket)}`).set(as(user));
    const dataSource = () => booted.app.get<DataSource>(getDataSourceToken() as never, { strict: false });
    const stored = async (ticketId: string, conversationId = known.get(ticketId)?.conversationId) =>
      JSON.parse((await dataSource().getRepository(VccTicketEntity).findOneByOrFail(conversationId === undefined ? { id: ticketId } : { conversationId, id: ticketId })).body) as { status: string; recipients: string[]; answer?: { actionId: string; answeredBy: string; via: string } };

    beforeAll(async () => {
      harness = await openDatabase(database(), []);
      booted = await boot(harness, database(), true);
    }, 60_000);
    afterAll(async () => {
      await booted.close();
      await harness.close();
    });
    beforeEach(() => {
      Directory.active = new Set([7, 8, 9]);
      StepUp.valid = new Set();
      StepUp.calls = [];
      Object.assign(gate, { verdict: { type: 'allow' }, result: { type: 'applied' }, applied: 0, checked: 0 });
      AppLog.log = new MemoryLog();
      stream.published = [];
      stream.failing = false;
      // The exception filter of `common` logs every 4xx: the answers are what is checked here.
      jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    });
    afterEach(() => jest.restoreAllMocks());

    describe('who may call (the same 401 for everyone who is not a person\'s session)', () => {
      it.each([
        ['no session', null],
        ['the admin key', { id: 0, admin: true, kind: 'admin-token' }],
        ['local trust with an id (no anchored session rule)', { id: 7, admin: true, kind: 'local-trust' }],
        ['a user session without the human marker', { id: 7, admin: false, kind: 'user' }],
        ['an API token', { ...session, isApiToken: true }],
      ])('refuses %s on every route', async (_label, user) => {
        const { ticketId } = await ask();
        for (const response of [await http().get(BASE).set(as(user)), await read(ticketId, user), await answer(ticketId, { actionId: 'approve' }, user)]) {
          expect(response.status).toBe(401);
        }
        expect((await stored(ticketId)).status).toBe('open');
      });

      it('refuses a session that also carries a service credential', async () => {
        const { ticketId } = await ask();
        expect((await read(ticketId).set('x-service', '1')).status).toBe(401);
      });

      it('a `local-trust` principal counts only through the app\'s own rule (anchored interface session), never by itself', async () => {
        const desktop = await boot(harness, database(), { humanSession: DesktopHumanSession });
        try {
          const local = { id: 7, admin: true, kind: 'local-trust' };
          const base = request(desktop.app.getHttpServer());
          expect((await base.get(BASE).set(as(local))).status).toBe(401);
          expect((await base.get(BASE).set(as(local)).set('x-local-session', 'forged')).status).toBe(401);
          expect((await base.get(BASE).set(as(local)).set('x-local-session', 'anchored')).status).toBe(200);
          expect((await base.get(BASE).set(as(session))).status).toBe(200);
        } finally {
          await desktop.close();
        }
      });
    });

    describe('reading', () => {
      it('lists the open tickets of the person, soonest expiry first, and nobody else\'s', async () => {
        const first = await ask({ users: [8], expiresInMs: 2 * HOUR });
        const second = await ask({ users: [8], expiresInMs: HOUR });
        await ask({ users: [9] });
        const list = await http().get(`${BASE}?open=1`).set(as({ ...session, id: 8 }));
        expect(list.status).toBe(200);
        expect((list.body as Array<{ id: string }>).map((ticket) => ticket.id)).toEqual([second.handle, first.handle]);
        expect((await http().get(BASE).set(as({ ...session, id: 7 }))).body.filter((ticket: { id: string }) => [first.handle, second.handle].includes(ticket.id))).toEqual([]);
        expect((await http().get(`${BASE}?open=0`).set(as(session))).body).toMatchObject({ code: 'INVALID_INPUT' });
      });

      it('reads a ticket (summary, actions allowed here, step-up facts, countdown) and answers the same 404 for a stranger, an unregistered account and an unknown id', async () => {
        const { ticketId, handle } = await ask({ users: [7], freshProof: true });
        const own = await read(ticketId);
        expect(own.body).toMatchObject({ id: handle, status: 'open', freshProofRequired: true, stepUpPurpose: purposeOf(ticketId), answeredByMe: false, actions: [{ id: 'approve', allowedHere: true }, { id: 'deny', allowedHere: true }], summary: { title: { key: 'test.title' }, body: { raw: 'Deploy build 42?' } } });
        const stranger = await read(ticketId, { ...session, id: 8 });
        const unknown = await read(encodeTicketHandle({ conversationId: 'q:test:unknown', ticketId: randomUUID() }));
        const malformed = await http().get(`${BASE}/a%20b`).set(as(session));
        const bare = await http().get(`${BASE}/${ticketId}`).set(as(session));
        for (const response of [stranger, unknown, malformed, bare]) expect([response.status, response.body.code, response.body.message]).toEqual([404, 'NOT_FOUND', 'Not found']);
      });

      it('a registered account that is not a recipient of the ticket gets the 404 too (the index alone gives no access)', async () => {
        const { conversationId, ticketId } = await ask({ users: [7] });
        await booted.registry.register({ conversationId, userIds: [9] });
        expect((await read(ticketId, { ...session, id: 9 })).status).toBe(404);
        expect((await answer(ticketId, { actionId: 'approve' }, { ...session, id: 9 })).status).toBe(404);
        expect((await stored(ticketId)).status).toBe('open');
      });
    });

    it('access needs BOTH the registered account link and the recipient seat: a recipient whose link is gone (shared conversation, link removed) sees nothing and answers nothing', async () => {
      const { ticketId, handle } = await ask({ users: [7, 8] });
      await dataSource().getRepository(ConvConversationAccountEntity).delete({ userId: 8 });
      const asEight = { ...session, id: 8 };
      expect((await http().get(BASE).set(as(asEight))).body.filter((ticket: { id: string }) => ticket.id === handle)).toEqual([]);
      expect((await read(ticketId, asEight)).status).toBe(404);
      expect((await answer(ticketId, { actionId: 'approve' }, asEight)).status).toBe(404);
      expect((await stored(ticketId)).status).toBe('open');
      expect((await read(ticketId)).status).toBe(200);
    });

    describe('answering', () => {
      it('accepts the answer of a recipient: 200, the ticket is answered in the kit table by that person through the in-app channel, and the answer is traced', async () => {
        const { ticketId, handle } = await ask();
        const response = await answer(ticketId, { actionId: 'approve' });
        expect(response.status).toBe(200);
        expect(response.body).toMatchObject({ id: handle, status: 'answered', answeredVia: 'inapp', answeredByMe: true });
        expect(await stored(ticketId)).toMatchObject({ status: 'answered', answer: { actionId: 'approve', answeredBy: 'u:7', via: 'inapp' } });
        expect(AppLog.log.of('conversation.ticket.answer')).toMatchObject([{ outcome: 'ok', fields: { via: 'inapp', stepUp: false } }]);
      });

      it('first answer wins: a second answer is 409 ALREADY_ANSWERED and changes nothing; two recipients answering at once get one 200 and one 409', async () => {
        const solo = await ask();
        expect((await answer(solo.ticketId, { actionId: 'approve' })).status).toBe(200);
        const late = await answer(solo.ticketId, { actionId: 'deny' });
        expect([late.status, late.body.code, late.body.details.via]).toEqual([409, 'ALREADY_ANSWERED', 'inapp']);
        expect((await stored(solo.ticketId)).answer?.actionId).toBe('approve');
        const race = await ask({ users: [7, 8] });
        const results = await Promise.all([answer(race.ticketId, { actionId: 'approve' }, { ...session, id: 7 }), answer(race.ticketId, { actionId: 'deny' }, { ...session, id: 8 })]);
        expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
        const winner = (await stored(race.ticketId)).answer;
        expect(results.find((result) => result.status === 409)?.body.code).toBe('ALREADY_ANSWERED');
        expect(results.find((result) => result.status === 200)?.body.answeredByMe).toBe(true);
        expect(winner?.answeredBy === 'u:7' ? 'approve' : 'deny').toBe(winner?.actionId);
      });

      it('refuses an expired ticket with 410 EXPIRED and a cancelled one with 409 CANCELLED, without touching them', async () => {
        const expiring = await ask({ expiresInMs: 60_000 });
        const real = Date.now();
        jest.spyOn(Date, 'now').mockReturnValue(real + 2 * HOUR);
        const expired = await answer(expiring.ticketId, { actionId: 'approve' });
        jest.restoreAllMocks();
        expect([expired.status, expired.body.code]).toEqual([410, 'EXPIRED']);
        expect((await stored(expiring.ticketId)).status).not.toBe('answered');
        const cancelling = await ask();
        await booted.host.submit(cancelling.conversationId, [{ type: 'cancel', t: Date.now(), ticketId: cancelling.ticketId, reason: 'test' }]);
        const cancelled = await answer(cancelling.ticketId, { actionId: 'approve' });
        expect([cancelled.status, cancelled.body.code]).toEqual([409, 'CANCELLED']);
      });

      it('refuses an unknown action, a body that is not valid, an unknown surface and a ticket id that is not an id, each with its code', async () => {
        const { ticketId } = await ask();
        const code = async (body: Record<string, unknown> | string) => (await http().post(`${BASE}/${h(ticketId)}/answer`).set(as(session)).send(body as never)).body.code;
        expect(await code({ actionId: 'launch' })).toBe('INVALID_INPUT');
        expect(await code({})).toBe('INVALID_INPUT');
        expect(await code({ actionId: ['approve'] })).toBe('INVALID_INPUT');
        expect(await code({ actionId: 'approve', stepUpProof: '' })).toBe('INVALID_INPUT');
        expect(await code({ actionId: 'approve', surface: 'tele gram' })).toBe('INVALID_INPUT');
        expect(await code({ actionId: 'approve', surface: 'telegram' })).toBe('INVALID_INPUT');
        expect((await answer('bad id!', { actionId: 'approve' })).status).toBe(404);
        expect((await stored(ticketId)).status).toBe('open');
        expect((await answer(ticketId, { actionId: 'approve', surface: 'quest' })).status).toBe(200);
      });

      it('refuses a channel the question does not accept (403 CHANNEL_NOT_ALLOWED) and an account that is no longer active (the stranger\'s 404)', async () => {
        const telegramOnly = await ask({ answerableFrom: ['telegram'] });
        const refused = await answer(telegramOnly.ticketId, { actionId: 'approve' });
        expect([refused.status, refused.body.code, refused.body.details.required]).toEqual([403, 'CHANNEL_NOT_ALLOWED', ['telegram']]);
        const { ticketId } = await ask();
        Directory.active.delete(7);
        expect((await answer(ticketId, { actionId: 'approve' })).status).toBe(404);
        expect((await stored(ticketId)).status).toBe('open');
      });

      it('runs the app\'s gate: a check that refuses leaves the ticket open with the code, an apply that refuses too, and a gate that allows applies once', async () => {
        const checked = await ask({ gated: true });
        gate.verdict = { type: 'refuse', code: 'NOT_ALLOWED_NOW' };
        const refusedCheck = await answer(checked.ticketId, { actionId: 'approve' });
        expect([refusedCheck.status, refusedCheck.body.code, refusedCheck.body.details.reason]).toEqual([409, 'ANSWER_REFUSED', 'NOT_ALLOWED_NOW']);
        expect(gate.applied).toBe(0);
        expect((await stored(checked.ticketId)).status).toBe('open');
        gate.verdict = { type: 'allow' };
        gate.result = { type: 'refused', code: 'STALE_STATE' };
        const refusedApply = await answer(checked.ticketId, { actionId: 'approve' });
        expect([refusedApply.status, refusedApply.body.details.reason]).toEqual([409, 'STALE_STATE']);
        expect((await stored(checked.ticketId)).status).toBe('open');
        gate.result = { type: 'applied' };
        expect((await answer(checked.ticketId, { actionId: 'approve' })).status).toBe(200);
        expect(gate.applied).toBe(2);
        expect((await stored(checked.ticketId)).status).toBe('answered');
      });

      it('words a gate code that is not a plain code as a generic one (never a handler\'s free text)', async () => {
        const { ticketId } = await ask({ gated: true });
        gate.verdict = { type: 'refuse', code: 'because the secret is s3cr3t' };
        expect((await answer(ticketId, { actionId: 'approve' })).body.details.reason).toBe('ERROR');
      });
    });

    describe('live updates', () => {
      it('tells every account of the conversation that the question is closed, on the live topic, once it is answered', async () => {
        const { ticketId } = await ask({ users: [7, 8] });
        expect((await answer(ticketId, { actionId: 'approve' })).status).toBe(200);
        expect(stream.published.map((entry) => [entry.topic, entry.event.type, entry.event.id, entry.audience.userId]).sort()).toEqual([
          ['conversation.tickets', 'ticket.closed', h(ticketId), 7],
          ['conversation.tickets', 'ticket.closed', h(ticketId), 8],
        ]);
        expect(stream.published[0].event.data).toEqual({ status: 'answered' });
      });

      it('publishes nothing for a refused answer, and a stream that fails never fails the answer', async () => {
        const refused = await ask();
        expect((await answer(refused.ticketId, { actionId: 'launch' })).status).toBe(400);
        expect(stream.published).toEqual([]);
        const { ticketId } = await ask();
        stream.failing = true;
        expect((await answer(ticketId, { actionId: 'approve' })).status).toBe(200);
        expect((await stored(ticketId)).status).toBe('answered');
      });
    });

    describe('step-up (a question that needs a recent proof of identity)', () => {
      it('asks for the proof first (403 STEP_UP_REQUIRED with the person\'s accepted methods and the purpose), leaving the ticket open and the proof port untouched', async () => {
        const { ticketId } = await ask({ freshProof: true });
        const response = await answer(ticketId, { actionId: 'approve' });
        expect([response.status, response.body.code]).toEqual([403, 'STEP_UP_REQUIRED']);
        expect(response.body.details).toMatchObject({ methods: ['wallet'], purpose: purposeOf(ticketId) });
        expect(StepUp.calls).toEqual([]);
        expect((await stored(ticketId)).status).toBe('open');
        expect(AppLog.log.of('conversation.ticket.stepup')).toMatchObject([{ outcome: 'info', fields: { state: 'required' } }]);
      });

      it('then accepts it: the proof is consumed ONCE, for this ticket, this person and the answering request, and the ticket is answered', async () => {
        const { ticketId } = await ask({ freshProof: true });
        StepUp.valid.add(`proof-1|${purposeOf(ticketId)}|7`);
        const response = await answer(ticketId, { actionId: 'approve', stepUpProof: 'proof-1' });
        expect(response.status).toBe(200);
        expect(response.body).toMatchObject({ status: 'answered', answeredByMe: true });
        expect(StepUp.calls).toHaveLength(1);
        expect(StepUp.calls[0]).toMatchObject({ proofId: 'proof-1', purpose: purposeOf(ticketId), userId: 7, context: { methods: ['wallet', 'totp'] } });
        expect((StepUp.calls[0].context?.request as { headers?: unknown }).headers).toBeDefined();
        expect(AppLog.log.of('conversation.ticket.stepup').map((trace) => [trace.outcome, trace.fields.state])).toEqual([['ok', 'consumed']]);
        expect(AppLog.log.of('conversation.ticket.answer')).toMatchObject([{ outcome: 'ok', fields: { stepUp: true } }]);
      });

      it('a wrong proof, a proof for another ticket or another person, and a replayed proof leave the ticket open (STEP_UP_REQUIRED) and nothing answered', async () => {
        const first = await ask({ freshProof: true });
        const second = await ask({ freshProof: true });
        StepUp.valid.add(`p-first|${purposeOf(first.ticketId)}|7`);
        for (const [ticket, proof] of [[second.ticketId, 'p-first'], [first.ticketId, 'unknown']] as const) {
          const refused = await answer(ticket, { actionId: 'approve', stepUpProof: proof });
          expect([refused.status, refused.body.code]).toEqual([403, 'STEP_UP_REQUIRED']);
          expect((await stored(ticket)).status).toBe('open');
        }
        expect((await answer(first.ticketId, { actionId: 'approve', stepUpProof: 'p-first' })).status).toBe(200);
        const replay = await answer(second.ticketId, { actionId: 'approve', stepUpProof: 'p-first' });
        expect(replay.status).toBe(403);
        expect((await stored(second.ticketId)).status).toBe('open');
        expect(AppLog.log.of('conversation.ticket.stepup').some((trace) => trace.outcome === 'info' && trace.fields.code === 'INVALID_PROOF')).toBe(true);
      });

      it('a proof is spent only by the WINNER: of two answers racing for a freshProof ticket, one is answered and exactly one proof is consumed', async () => {
        const { ticketId } = await ask({ users: [7, 8], freshProof: true });
        StepUp.valid.add(`pa|${purposeOf(ticketId)}|7`).add(`pb|${purposeOf(ticketId)}|8`);
        const results = await Promise.all([answer(ticketId, { actionId: 'approve', stepUpProof: 'pa' }, { ...session, id: 7 }), answer(ticketId, { actionId: 'deny', stepUpProof: 'pb' }, { ...session, id: 8 })]);
        expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
        expect(StepUp.calls).toHaveLength(1);
        expect(StepUp.valid.size).toBe(1);
      });

      it('a proof is never kept: nothing is left stashed after an answer, even one the gate refused before the proof was spent (and then the proof is still unspent)', async () => {
        const proofs = booted.app.get(ConversationAnswerProofs, { strict: false }) as unknown as { pending: Map<string, unknown> };
        const accepted = await ask({ freshProof: true });
        StepUp.valid.add(`px|${purposeOf(accepted.ticketId)}|7`);
        await answer(accepted.ticketId, { actionId: 'approve', stepUpProof: 'px' });
        expect(proofs.pending.size).toBe(0);
        const gated = await ask({ freshProof: true, gated: true });
        gate.verdict = { type: 'refuse', code: 'NOT_NOW' };
        StepUp.valid.add(`py|${purposeOf(gated.ticketId)}|7`);
        const refused = await answer(gated.ticketId, { actionId: 'approve', stepUpProof: 'py' });
        expect([refused.status, refused.body.details.reason]).toEqual([409, 'NOT_NOW']);
        expect(proofs.pending.size).toBe(0);
        expect(StepUp.valid.has(`py|${purposeOf(gated.ticketId)}|7`)).toBe(true);
      });

      it('a proof sent for a question that does not need one is ignored (nothing consumed)', async () => {
        const { ticketId } = await ask();
        StepUp.valid.add(`py|${purposeOf(ticketId)}|7`);
        expect((await answer(ticketId, { actionId: 'approve', stepUpProof: 'py' })).status).toBe(200);
        expect(StepUp.calls).toEqual([]);
      });
    });

    describe('ticket ids are only unique per conversation: the handle names both parts', () => {
      it('the same ticket id in two conversations: each handle reaches its own ticket only, a recipient of one cannot reach the other, and answering one leaves the other open', async () => {
        const a = await ask({ ticketId: 'same-id', body: 'first', users: [7, 8] });
        const b = await ask({ ticketId: 'same-id', body: 'second', users: [7] });
        expect(a.handle).not.toBe(b.handle);
        expect((await read(a.handle)).body).toMatchObject({ id: a.handle, summary: { body: { raw: 'first' } } });
        expect((await read(b.handle)).body).toMatchObject({ id: b.handle, summary: { body: { raw: 'second' } } });
        const mine = (await http().get(BASE).set(as(session))).body as Array<{ id: string; summary: { body: { raw: string } } }>;
        expect(mine.filter((ticket) => [a.handle, b.handle].includes(ticket.id)).map((ticket) => [ticket.id, ticket.summary.body.raw]).sort()).toEqual([[a.handle, 'first'], [b.handle, 'second']].sort());
        // 8 is a recipient of A only: B's handle is the stranger's 404 for 8, though the ticket id is the same.
        expect((await read(a.handle, { ...session, id: 8 })).status).toBe(200);
        expect((await read(b.handle, { ...session, id: 8 })).status).toBe(404);
        expect((await answer(b.handle, { actionId: 'approve' }, { ...session, id: 8 })).status).toBe(404);
        expect((await answer(a.handle, { actionId: 'approve' })).status).toBe(200);
        expect((await stored('same-id', a.conversationId)).status).toBe('answered');
        expect((await stored('same-id', b.conversationId)).status).toBe('open');
        expect((await read(b.handle)).body).toMatchObject({ status: 'open' });
      });

      it('a step-up proof issued for one of them is refused for the other (the purposes differ) and is not spent; it still answers its own', async () => {
        const a = await ask({ ticketId: 'same-proof', freshProof: true });
        const b = await ask({ ticketId: 'same-proof', freshProof: true });
        const purposeA = stepUpPurposeOf(a.conversationId, a.ticketId);
        const purposeB = stepUpPurposeOf(b.conversationId, b.ticketId);
        expect(purposeA).not.toBe(purposeB);
        expect((await read(a.handle)).body.stepUpPurpose).toBe(purposeA);
        StepUp.valid.add(`pa|${purposeA}|7`);
        const refused = await answer(b.handle, { actionId: 'approve', stepUpProof: 'pa' });
        expect([refused.status, refused.body.code]).toEqual([403, 'STEP_UP_REQUIRED']);
        expect(StepUp.calls.map((call) => call.purpose)).toEqual([purposeB]);
        expect(StepUp.valid.has(`pa|${purposeA}|7`)).toBe(true);
        expect((await stored('same-proof', b.conversationId)).status).toBe('open');
        expect((await answer(a.handle, { actionId: 'approve', stepUpProof: 'pa' })).status).toBe(200);
        expect((await stored('same-proof', a.conversationId)).status).toBe('answered');
      });

      it('tells ONLY the accounts that are recipients of the ticket that it is closed (a registered account that is not a recipient is told nothing), with the handle as the id', async () => {
        const { conversationId, ticketId, handle } = await ask({ users: [7, 8] });
        await booted.registry.register({ conversationId, userIds: [9] });
        expect((await answer(ticketId, { actionId: 'approve' })).status).toBe(200);
        expect(stream.published.map((entry) => [entry.event.id, entry.audience.userId]).sort()).toEqual([[handle, 7], [handle, 8]]);
      });

      it('an account deactivated since sees no question in the list and gets the stranger\'s 404 on a read (like on an answer)', async () => {
        const { ticketId } = await ask();
        expect((await http().get(BASE).set(as(session))).body.length).toBeGreaterThan(0);
        Directory.active.delete(7);
        expect((await http().get(BASE).set(as(session))).body).toEqual([]);
        const read404 = await read(ticketId);
        expect([read404.status, read404.body.code]).toEqual([404, 'NOT_FOUND']);
      });
    });

    describe('the erasure of a person from a shared conversation, on the real core', () => {
      it('revokes the person from the open ticket (the others keep the question) and the person no longer reaches it', async () => {
        Directory.active.add(10);
        const { ticketId, handle } = await ask({ users: [8, 10] });
        expect((await stored(ticketId)).recipients).toEqual(['u:8', 'u:10']);
        const erasure = booted.app.get(ConversationErasure, { strict: false });
        expect(await erasure.eraseAccount(10)).toMatchObject({ shared: 1, revoked: 1 });
        expect((await stored(ticketId)).recipients).toEqual(['u:8']);
        expect((await read(handle, { ...session, id: 8 })).status).toBe(200);
        expect((await read(handle, { ...session, id: 10 })).status).toBe(404);
      });
    });

    describe('the boundary', () => {
      it('answers a failure that is not the module\'s with 500 INTERNAL and no detail (no SQL, no message)', async () => {
        const { ticketId } = await ask();
        jest.spyOn(booted.host, 'submit').mockRejectedValueOnce(Object.assign(new Error('SELECT secret FROM users WHERE token = abc'), { code: 'SQLITE_ERROR' }));
        const response = await answer(ticketId, { actionId: 'approve' });
        expect([response.status, response.body.code, response.body.message]).toEqual([500, 'INTERNAL', 'Internal error']);
        expect(JSON.stringify(response.body)).not.toMatch(/SELECT|secret|token/);
        expect(AppLog.log.of('conversation.ticket.answer')).toMatchObject([{ outcome: 'violation', fields: { code: 'INTERNAL' } }]);
      });

      it('a conversation busy elsewhere is 409 IN_PROGRESS (nothing acknowledged), not a 500', async () => {
        const { ConversationBusyError } = await import('../core/kits/nest');
        const { ticketId } = await ask();
        jest.spyOn(booted.host, 'submit').mockRejectedValueOnce(new ConversationBusyError('busy'));
        const response = await answer(ticketId, { actionId: 'approve' });
        expect([response.status, response.body.code]).toEqual([409, 'IN_PROGRESS']);
      });

      it('every route of the controller sits behind the human-session guard and the error boundary, in that order, with no write route left unclassified', () => {
        const interceptors = [ConversationHumanSessionInterceptor, ConversationTicketErrorInterceptor];
        const critical = routesOf(ConversationTicketsController).map((route) => ({ method: route.method as 'GET' | 'POST', path: route.path, interceptors }));
        expect(critical.map((route) => `${route.method} ${route.path}`).sort()).toEqual([`GET ${BASE}`, `GET ${BASE}/:id`, `POST ${BASE}/:id/answer`]);
        expect(findRouteMismatches(ConversationTicketsController, critical)).toEqual([]);
        expect(findUnclassifiedWriteRoutes(ConversationTicketsController, critical, [])).toEqual([]);
        expect(findShadowedRoutes(ConversationTicketsController)).toEqual([]);
      });
    });
  });
}

/** The module without the family: no route is exposed. */
export function describeTicketRoutesOff(name: string, database: () => HarnessDatabase): void {
  describe(`the tickets routes are off by default on ${name}`, () => {
    it('exposes no route unless `routes.tickets` is set', async () => {
      const harness = await openDatabase(database(), []);
      const booted = await boot(harness, database(), undefined);
      try {
        const base = request(booted.app.getHttpServer());
        expect((await base.get(BASE).set(as(session))).status).toBe(404);
        expect((await base.post(`${BASE}/x/answer`).set(as(session)).send({ actionId: 'approve' })).status).toBe(404);
      } finally {
        await booted.close();
        await harness.close();
      }
    }, 60_000);
  });
}

