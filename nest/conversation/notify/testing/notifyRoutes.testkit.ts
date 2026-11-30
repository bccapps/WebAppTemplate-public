/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The `notify` route family over HTTP, on a real database (SQLite and Postgres), with the module's REAL providers (`conversationNotifyProviders`: the Nest wiring is part of
// what is tested): who may call (a person's session only, the same 401 for everyone else), every row scoped to the caller (a stranger gets the same 404 as an unknown id),
// the answers' shapes, the error boundary (no SQL, no value of the request).

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Module, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getDataSourceToken, TypeOrmModule } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import request from 'supertest';
import { AppExceptionFilter } from '../../../common/exceptions/AppExceptionFilter';
import { CronLockService } from '../../../common/services/CronLockService';
import { InstanceRoleService } from '../../../common/services/InstanceRoleService';
import { ModuleConfigService } from '../../../common/services/ModuleConfigService';
import { CONVERSATION_ENTITIES } from '../../conversationEntities';
import { ConversationConfig } from '../../ConversationConfig';
import { ConvUserChannelEntity } from '../../entities/ConvUserChannelEntity';
import { ConversationKeyService } from '../../host/ConversationKeyService';
import { ConversationSecrets } from '../../host/ConversationSecrets';
import { ConversationUserChannels } from '../../host/ConversationUserChannels';
import { PressBindings } from '../../host/pressBindings';
import { CONVERSATION_CORE, CONVERSATION_DIRECTORY, CONVERSATION_LOG, CONVERSATION_OPTIONS, CONVERSATION_SECRET_STORE } from '../../ports';
import { CONVERSATION_HUMAN_SESSION, DEFAULT_PARTICIPANT_RULE, StandardHumanSession } from '../../tickets/ticketPorts';
import { MemoryLog, openDatabase, useTestKeyEnv, type HarnessDatabase, type OpenDatabase } from '../../testing/conversationHarness';
import { ConvNoticeEntity } from '../../entities/ConvNoticeEntity';
import { ConversationNoticeInbox } from '../ConversationNoticeInbox';
import { ConversationNotifier } from '../ConversationNotifier';
import { NotifyConnectors } from '../NotifyConnectors';
import { CONVERSATION_NOTIFY_ENTITIES } from '../notifyEntities';
import { conversationNotifyControllers, conversationNotifyProviders } from '../notifyProviders';
import type { ConversationNotifyOptions } from '../notifyOptions';
import { browserSubscription, loadCoreOnce, notice, vapidPair } from './notifyRig.testkit';

const BASE = '/api/v1/conversation/me';
const ENTITIES = [...new Set<Function>([...CONVERSATION_ENTITIES, ...CONVERSATION_NOTIFY_ENTITIES])];

class Directory {
  async isActive(userId: number): Promise<boolean> { return [7, 8, 9].includes(userId); }
  async isAdmin(): Promise<boolean> { return false; }
}

const session = { id: 7, admin: false, kind: 'user', isHumanSession: true };
const stranger = { id: 8, admin: false, kind: 'user', isHumanSession: true };
const as = (user: Record<string, unknown> | null): Record<string, string> => (user === null ? {} : { 'x-user': JSON.stringify(user) });

interface Booted {
  app: INestApplication;
  close(): Promise<void>;
}

const NOTIFY: ConversationNotifyOptions = { webpush: { publicKey: vapidPair().publicKey, secretRef: 'vapid-ref', contact: 'mailto:ops@example.org' } };

@Module({ providers: [{ provide: ModuleConfigService, useValue: { register: () => undefined, getResolvedValue: () => undefined } }, { provide: CronLockService, useValue: { runIfDue: async () => true } }, { provide: InstanceRoleService, useValue: { isWorker: () => false } }], exports: [ModuleConfigService, CronLockService, InstanceRoleService] })
class FakeCommonModule {}

async function boot(database: OpenDatabase, schema: HarnessDatabase, notify: ConversationNotifyOptions): Promise<Booted> {
  useTestKeyEnv();
  const options = database.dataSource.options as unknown as { url?: string; schema?: string };
  const connection = schema.type === 'sqlite' ? { type: 'better-sqlite3' as const, database: ':memory:' } : { type: 'postgres' as const, url: options.url, schema: options.schema };
  const log = new MemoryLog();
  const module = await Test.createTestingModule({
    imports: [TypeOrmModule.forRoot({ ...connection, entities: ENTITIES, synchronize: true } as never), TypeOrmModule.forFeature(ENTITIES), FakeCommonModule],
    controllers: conversationNotifyControllers({ routes: { notify: true } }),
    providers: [
      ConversationKeyService,
      PressBindings,
      ConversationConfig,
      ConversationSecrets,
      ConversationUserChannels,
      Directory,
      { provide: CONVERSATION_DIRECTORY, useExisting: Directory },
      { provide: CONVERSATION_LOG, useValue: log },
      { provide: CONVERSATION_OPTIONS, useValue: { background: false, kitTickets: true, tickets: null, participants: DEFAULT_PARTICIPANT_RULE } },
      { provide: CONVERSATION_CORE, useValue: {} },
      { provide: CONVERSATION_SECRET_STORE, useValue: null },
      { provide: CONVERSATION_HUMAN_SESSION, useClass: StandardHumanSession },
      ...conversationNotifyProviders(notify),
    ],
  }).compile();
  const app = module.createNestApplication();
  app.useGlobalFilters(new AppExceptionFilter({ safeNotify: () => undefined } as never));
  app.use((req: { headers: Record<string, string | undefined>; user?: unknown; servicePrincipal?: unknown }, _res: unknown, next: () => void) => {
    if (req.headers['x-user']) req.user = JSON.parse(req.headers['x-user']);
    if (req.headers['x-service']) req.servicePrincipal = {};
    next();
  });
  await app.init();
  await app.listen(0);
  return { app, close: () => app.close() };
}

export function describeNotifyRoutes(name: string, database: () => HarnessDatabase): void {
  describe(`the notify routes of the conversation module on ${name}`, () => {
    let harness: OpenDatabase;
    let booted: Booted;
    const http = () => request(booted.app.getHttpServer());
    const dataSource = () => booted.app.get<DataSource>(getDataSourceToken() as never, { strict: false });
    const inbox = () => booted.app.get(ConversationNoticeInbox, { strict: false });

    beforeAll(async () => {
      await loadCoreOnce();
      harness = await openDatabase(database(), []);
      booted = await boot(harness, database(), NOTIFY);
    }, 60_000);
    afterAll(async () => {
      await booted.close();
      await harness.close();
    });
    beforeEach(async () => {
      for (const entity of [...CONVERSATION_NOTIFY_ENTITIES, ConvUserChannelEntity]) await dataSource().getRepository(entity).clear();
      // The exception filter of `common` logs every 4xx: the answers are what is checked here.
      jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    });
    afterEach(() => jest.restoreAllMocks());

    it('the module\'s own providers wire in Nest: notifier, connectors (the configured Web Push), box', () => {
      expect(booted.app.get(ConversationNotifier, { strict: false })).toBeDefined();
      expect(booted.app.get(NotifyConnectors, { strict: false }).kinds).toEqual(['webpush']);
      expect(conversationNotifyControllers({})).toEqual([]);
      expect(conversationNotifyControllers({ routes: {} })).toEqual([]);
      expect(conversationNotifyControllers({ routes: { notify: true } })).toHaveLength(1);
    });

    describe('who may call (the same 401 for everyone who is not a person\'s session)', () => {
      const routes: Array<[string, string]> = [
        ['get', `${BASE}/prefs`],
        ['put', `${BASE}/prefs`],
        ['get', `${BASE}/webpush`],
        ['post', `${BASE}/webpush`],
        ['post', `${BASE}/webpush/unsubscribe`],
        ['get', `${BASE}/notices`],
        ['post', `${BASE}/notices/00000000-0000-4000-8000-000000000000/read`],
      ];
      it.each([
        ['no session', null],
        ['the admin key', { id: 0, admin: true, kind: 'admin-token' }],
        ['local trust with an id (no anchored session rule)', { id: 7, admin: true, kind: 'local-trust' }],
        ['a user session without the human marker', { id: 7, admin: false, kind: 'user' }],
        ['an API token', { ...session, isApiToken: true }],
      ])('refuses %s on every route', async (_label, user) => {
        await inbox().store(7, notice(), Date.now());
        for (const [method, path] of routes) {
          const response = await (http() as unknown as Record<string, (path: string) => request.Test>)[method](path).set(as(user)).send({});
          expect([method, path, response.status]).toEqual([method, path, 401]);
        }
        expect((await inbox().list(7)).unread).toBe(1);
        expect(await dataSource().getRepository('ConvUserPrefEntity').count()).toBe(0);
        expect(await dataSource().getRepository('ConvWebPushSubscriptionEntity').count()).toBe(0);
      });

      it('refuses a session that also carries a service credential, on every route', async () => {
        for (const [method, path] of routes) {
          const response = await (http() as unknown as Record<string, (path: string) => request.Test>)[method](path).set(as(session)).set('x-service', '1').send({});
          expect([method, path, response.status]).toEqual([method, path, 401]);
        }
      });
    });

    describe('the in-app box', () => {
      it('lists the person\'s own notices only, newest first, with the unread count; the words are the core\'s Text, not a sentence of the module', async () => {
        await inbox().store(7, notice({ title: { key: 'a.b', params: { n: 1 } }, url: '/p/1' }), 1000);
        await inbox().store(7, notice({ title: { raw: 'second' } }), 2000);
        await inbox().store(8, notice({ title: { raw: 'theirs' } }), 3000);
        const response = await http().get(`${BASE}/notices`).set(as(session));
        expect(response.status).toBe(200);
        expect(response.body.unread).toBe(2);
        expect(response.body.notices.map((entry: { title: unknown }) => entry.title)).toEqual([{ raw: 'second' }, { key: 'a.b', params: { n: 1 } }]);
        expect(JSON.stringify(response.body)).not.toContain('theirs');
        expect((await http().get(`${BASE}/notices?unread=1&limit=1`).set(as(session))).body.notices).toHaveLength(1);
        expect((await http().get(`${BASE}/notices?limit=abc`).set(as(session))).body.notices).toHaveLength(2);
      });

      it('reads (acknowledges) the caller\'s own notice; a stranger\'s, an unknown id and a non-UUID are the SAME 404', async () => {
        const mine = await inbox().store(7, notice(), 1000);
        const missing = await http().post(`${BASE}/notices/00000000-0000-4000-8000-000000000000/read`).set(as(stranger));
        const theirs = await http().post(`${BASE}/notices/${mine.id}/read`).set(as(stranger));
        const junk = await http().post(`${BASE}/notices/not-a-uuid/read`).set(as(session));
        expect([missing.status, theirs.status, junk.status]).toEqual([404, 404, 404]);
        const shape = ({ code, message, statusCode }: Record<string, unknown>) => ({ code, message, statusCode });
        expect(shape(theirs.body)).toEqual(shape(missing.body));
        expect(shape(junk.body)).toEqual(shape(missing.body));
        expect((await inbox().list(7)).unread).toBe(1);
        const read = await http().post(`${BASE}/notices/${mine.id}/read`).set(as(session));
        expect(read.status).toBe(200);
        expect(read.body).toMatchObject({ id: mine.id, read: true });
        expect((await inbox().list(7)).unread).toBe(0);
      });
    });

    describe('preferences', () => {
      it('answers the defaults and the configured channels with whether each can send, then saves quiet hours, zone, bypass and a channel switch', async () => {
        const first = await http().get(`${BASE}/prefs`).set(as(session));
        expect(first.status).toBe(200);
        expect(first.body).toEqual({ quietHours: null, timezone: 'UTC', criticalBypass: true, routing: null, inappDisplay: 'toast', channels: [{ channel: 'webpush', enabled: false, adminDisabled: false, ready: false, notReadyCode: 'NOT_LINKED' }] });
        const saved = await http().put(`${BASE}/prefs`).set(as(session)).send({ quietHours: { start: '22:00', end: '07:00' }, timezone: 'Europe/Paris', criticalBypass: false, channels: { webpush: true } });
        expect(saved.status).toBe(200);
        expect(saved.body).toMatchObject({ quietHours: { start: '22:00', end: '07:00' }, timezone: 'Europe/Paris', criticalBypass: false, channels: [{ channel: 'webpush', enabled: true }] });
        expect((await http().get(`${BASE}/prefs`).set(as(stranger))).body).toMatchObject({ quietHours: null, channels: [{ enabled: false }] });
      });

      it('refuses a malformed body whole (nothing written), a channel the app does not serve, and an administrator\'s switch-off', async () => {
        for (const body of [{ quietHours: { start: '22:00' } }, { timezone: 'Mars/Base' }, { criticalBypass: 'yes' }, { channels: { telegram: true } }, { channels: { webpush: 'on' } }, { channels: [] }]) {
          const response = await http().put(`${BASE}/prefs`).set(as(session)).send(body);
          expect(response.status).toBe(400);
          expect(response.body.code).toBe('INVALID_INPUT');
        }
        const mixed = await http().put(`${BASE}/prefs`).set(as(session)).send({ criticalBypass: false, channels: { telegram: true } });
        expect(mixed.status).toBe(400);
        expect((await http().get(`${BASE}/prefs`).set(as(session))).body.criticalBypass).toBe(true);
        await dataSource().getRepository('ConvUserChannelEntity').insert({ userId: 7, channel: 'webpush', enabled: false, adminDisabled: true, position: 0, createdAt: 1, updatedAt: 1 });
        const blocked = await http().put(`${BASE}/prefs`).set(as(session)).send({ channels: { webpush: true } });
        expect([blocked.status, blocked.body.code]).toEqual([403, 'ADMIN_DISABLED']);
        expect((await http().get(`${BASE}/prefs`).set(as(session))).body.channels[0]).toMatchObject({ enabled: false, adminDisabled: true });
      });

      it('a body that mixes preferences with a switch an administrator forbids saves NOTHING (no partial write)', async () => {
        await dataSource().getRepository('ConvUserChannelEntity').insert({ userId: 7, channel: 'webpush', enabled: false, adminDisabled: true, position: 0, createdAt: 1, updatedAt: 1 });
        const before = (await http().get(`${BASE}/prefs`).set(as(session))).body;
        const blocked = await http().put(`${BASE}/prefs`).set(as(session)).send({ quietHours: { start: '21:00', end: '06:00' }, timezone: 'Europe/Paris', criticalBypass: false, channels: { webpush: true } });
        expect([blocked.status, blocked.body.code]).toEqual([403, 'ADMIN_DISABLED']);
        expect((await http().get(`${BASE}/prefs`).set(as(session))).body).toEqual(before);
        // Turning the same channel OFF alongside preferences is always the person's own.
        const off = await http().put(`${BASE}/prefs`).set(as(session)).send({ criticalBypass: false, channels: { webpush: false } });
        expect([off.status, off.body.criticalBypass]).toEqual([200, false]);
      });
    });

    describe('web push', () => {
      it('answers the VAPID public key (never a private one), subscribes the caller\'s browser, and unsubscribes only the caller\'s own endpoint', async () => {
        const state = await http().get(`${BASE}/webpush`).set(as(session));
        expect(state.body).toEqual({ available: true, publicKey: NOTIFY.webpush?.publicKey, subscriptions: 0 });
        expect(JSON.stringify(state.body)).not.toContain('vapid-ref');
        const mine = browserSubscription('mine');
        const theirs = browserSubscription('theirs');
        const subscribed = await http().post(`${BASE}/webpush`).set(as(session)).send({ endpoint: mine.endpoint, keys: { p256dh: mine.p256dh, auth: mine.auth } });
        expect([subscribed.status, subscribed.body.subscriptions]).toEqual([200, 1]);
        await http().post(`${BASE}/webpush`).set(as(stranger)).send({ endpoint: theirs.endpoint, keys: { p256dh: theirs.p256dh, auth: theirs.auth } });
        const unsubscribe = (who: typeof session, body: object) => http().post(`${BASE}/webpush/unsubscribe`).set(as(who)).send(body as never);
        const refused = await unsubscribe(session, { endpoint: theirs.endpoint });
        expect([refused.status, refused.body.subscriptions]).toEqual([200, 1]);
        expect((await http().get(`${BASE}/webpush`).set(as(stranger))).body.subscriptions).toBe(1);
        const own = await unsubscribe(session, { endpoint: mine.endpoint });
        expect([own.status, own.body.subscriptions]).toEqual([200, 0]);
        await http().post(`${BASE}/webpush`).set(as(session)).send({ endpoint: mine.endpoint, keys: { p256dh: mine.p256dh, auth: mine.auth } });
        expect((await unsubscribe(session, { endpoint: mine.endpoint })).body.subscriptions).toBe(0);
        expect((await unsubscribe(session, { endpoint: theirs.endpoint })).body.subscriptions).toBe(0);
        expect((await http().get(`${BASE}/webpush`).set(as(stranger))).body.subscriptions).toBe(1);
        expect((await unsubscribe(session, {})).status).toBe(400);
        // The endpoint never travels in a URL: the query form is gone (and `DELETE` with it), whatever it carries.
        await http().post(`${BASE}/webpush`).set(as(session)).send({ endpoint: mine.endpoint, keys: { p256dh: mine.p256dh, auth: mine.auth } });
        expect((await http().post(`${BASE}/webpush/unsubscribe?endpoint=${encodeURIComponent(mine.endpoint)}`).set(as(session)).send({})).status).toBe(400);
        expect((await http().delete(`${BASE}/webpush?endpoint=${encodeURIComponent(mine.endpoint)}`).set(as(session))).status).toBe(404);
        expect((await http().get(`${BASE}/webpush`).set(as(session))).body.subscriptions).toBe(1);
      });

      it('a known endpoint posted by another person without its keys is refused with the answer of a malformed endpoint, and stays the owner\'s', async () => {
        const mine = browserSubscription('mine2');
        const other = browserSubscription('other2');
        await http().post(`${BASE}/webpush`).set(as(session)).send({ endpoint: mine.endpoint, keys: { p256dh: mine.p256dh, auth: mine.auth } });
        const forged = await http().post(`${BASE}/webpush`).set(as(stranger)).send({ endpoint: mine.endpoint, keys: { p256dh: mine.p256dh, auth: other.auth } });
        const malformed = await http().post(`${BASE}/webpush`).set(as(stranger)).send({ endpoint: 'https://evil.example.org/x', keys: { p256dh: other.p256dh, auth: other.auth } });
        expect([forged.status, forged.body.code, forged.body.details]).toEqual([malformed.status, malformed.body.code, malformed.body.details]);
        expect(forged.status).toBe(400);
        expect((await http().get(`${BASE}/webpush`).set(as(session))).body.subscriptions).toBe(1);
        expect((await http().get(`${BASE}/webpush`).set(as(stranger))).body.subscriptions).toBe(0);
      });

      it('refuses an endpoint that is not a known push service (the server never calls an address a person picked) and malformed keys', async () => {
        const good = browserSubscription();
        for (const body of [{ endpoint: 'https://evil.example.org/push', keys: { p256dh: good.p256dh, auth: good.auth } }, { endpoint: 'http://fcm.googleapis.com/x', keys: { p256dh: good.p256dh, auth: good.auth } }, { endpoint: good.endpoint, keys: { p256dh: 'AAAA', auth: good.auth } }, {}, 'text']) {
          const response = await http().post(`${BASE}/webpush`).set(as(session)).send(body as never);
          expect([response.status, response.body.code]).toEqual([400, 'INVALID_INPUT']);
        }
        expect((await http().get(`${BASE}/webpush`).set(as(session))).body.subscriptions).toBe(0);
      });
    });

    describe('the error boundary', () => {
      it('a database failure is a generic 500 INTERNAL: no SQL, no table, no value of the request in the answer', async () => {
        const runner = dataSource().createQueryRunner();
        const table = dataSource().getMetadata(ConvNoticeEntity).tablePath;
        await runner.dropTable(table);
        await runner.release();
        const response = await http().get(`${BASE}/notices`).set(as(session));
        expect([response.status, response.body.code]).toEqual([500, 'INTERNAL']);
        expect(JSON.stringify(response.body)).not.toMatch(/conv_notice|select|sqlite|relation|no such table/i);
        await dataSource().synchronize();
      });
    });
  });
}
