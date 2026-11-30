/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The app's test bench of the conversation module (lot CX0; the successor of `interaction`'s `createInteractionHarness`): the WHOLE module booted by
// `ConversationModule.forRoot` on a real database (SQLite in memory, or a schema of a THROWAWAY Postgres the caller names), the real WASM core, HTTP with a
// test principal (`x-user` header), a directory of the test, a fake Web Push connector that sends nothing anywhere, a recording live stream. An app's spec
// builds its own services on `h.api` (`ConversationApi`) and reads the routes through `h.http()`. Never imported by production code.

import { Injectable, Module, type INestApplication, type Type } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { getDataSourceToken, TypeOrmModule } from '@nestjs/typeorm';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import { CommonModule } from '../../common/CommonModule';
import { AppExceptionFilter } from '../../common/exceptions/AppExceptionFilter';
import { EventStreamService } from '../../common/event-stream/EventStreamService';
import { CronLockService } from '../../common/services/CronLockService';
import { HealthContributorRegistry } from '../../common/services/HealthContributorRegistry';
import { InstanceRoleService } from '../../common/services/InstanceRoleService';
import { LocaleService } from '../../common/services/LocaleService';
import { ModuleConfigService } from '../../common/services/ModuleConfigService';
import { ConversationApi } from '../api/ConversationApi';
import { CONVERSATION_ENTITIES } from '../conversationEntities';
import { ConversationModule } from '../ConversationModule';
import type { ConversationModuleOptions } from '../conversationOptions';
import { ConversationUserChannels } from '../host/ConversationUserChannels';
import { ConversationWebPush } from '../notify/ConversationWebPush';
import { NotifyConnectors } from '../notify/NotifyConnectors';
import { NOTIFY_WEBPUSH_INSTANCE } from '../notify/notifyConstants';
import { browserSubscription, loadCoreOnce, NotifyFake, vapidPair } from '../notify/testing/notifyRig.testkit';
import type { ConversationDirectory, ConversationLog, ConversationStepUp, ConversationStepUpContext, ConversationTraceOutcome } from '../ports';
import { MemoryLog, useTestKeyEnv, type HarnessDatabase } from './conversationHarness';

/** The endpoint `subscribeBrowser` gives by default: on a known push host, so the module accepts it; the fake connector receives it. */
export const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/conversation-harness-endpoint-0001';

/** One account of the test directory. */
export interface TestAccount {
  active: boolean;
  admin: boolean;
  locale: string | null;
  email: string | null;
  name: string | null;
}

/** The app's directory, in memory: `add(id, { admin, active, locale, email, name })`; an unknown id is inactive. `adminUserIds` lists what `admin` says (a spec may lie in it). */
@Injectable()
export class TestDirectory implements ConversationDirectory {
  static current: TestDirectory | null = null;
  readonly accounts = new Map<number, TestAccount>();
  /** What `adminUserIds` answers when set (a stale or wrong listing); else the active administrators. */
  listedAdmins: number[] | null = null;

  constructor() {
    TestDirectory.current = this;
  }

  add(id: number, account: Partial<TestAccount> = {}): this {
    this.accounts.set(id, { active: true, admin: false, locale: null, email: null, name: null, ...account });
    return this;
  }

  async isActive(userId: number): Promise<boolean> {
    return this.accounts.get(userId)?.active === true;
  }

  async isAdmin(userId: number): Promise<boolean> {
    const account = this.accounts.get(userId);
    return account?.active === true && account.admin;
  }

  async localeOf(userId: number): Promise<string | null> {
    return this.accounts.get(userId)?.locale ?? null;
  }

  async verifiedEmailOf(userId: number): Promise<string | null> {
    return this.accounts.get(userId)?.email ?? null;
  }

  async adminUserIds(): Promise<number[]> {
    return this.listedAdmins ?? [...this.accounts].filter(([, account]) => account.active && account.admin).map(([id]) => id);
  }

  async displayNames(userIds: number[]): Promise<Map<number, string>> {
    return new Map(userIds.flatMap((id) => (this.accounts.get(id)?.name ? [[id, this.accounts.get(id)?.name as string] as const] : [])));
  }
}

/** A step-up port of the test: `issue(userId, purpose)` returns a proof id spendable once, for that person and purpose. */
@Injectable()
export class TestStepUp implements ConversationStepUp {
  static current: TestStepUp | null = null;
  readonly proofs = new Map<string, { userId: number; purpose: string }>();
  consumed = 0;

  constructor() {
    TestStepUp.current = this;
  }

  issue(userId: number, purpose: string): string {
    const id = `proof-${randomBytes(6).toString('hex')}`;
    this.proofs.set(id, { userId, purpose });
    return id;
  }

  async methods(): Promise<string[]> {
    return ['totp'];
  }

  async consume(proofId: string, purpose: string, userId: number, context?: ConversationStepUpContext): Promise<boolean> {
    const proof = this.proofs.get(proofId);
    if (proof === undefined || proof.userId !== userId || proof.purpose !== purpose || context?.request === undefined) return false;
    this.proofs.delete(proofId);
    this.consumed += 1;
    return true;
  }
}

/** `common`'s live stream, recorded. */
export class RecordingStream {
  readonly published: Array<{ topic: string; event: { type: string; id?: string; data?: unknown }; audience: { userId?: number } }> = [];

  publish(topic: string, event: { type: string; id?: string; data?: unknown }, audience: { userId?: number }): void {
    this.published.push({ topic, event, audience });
  }

  of(topic: string, userId: number): Array<{ type: string; id?: string; data?: unknown }> {
    return this.published.filter((entry) => entry.topic === topic && entry.audience.userId === userId).map((entry) => entry.event);
  }
}

/** The module's own words for the server side (`LocaleService` of `common`, read from the module's locale files of the spec's choice). */
export class TestLocales {
  constructor(private readonly texts: Record<string, Record<string, string>> = {}) {}

  async translate(key: string, lang: string): Promise<string> {
    return this.texts[lang]?.[key] ?? key;
  }
}

export interface ConversationHarnessOptions {
  database: HarnessDatabase;
  /** Options of the module beside the harness's directory (default: every route family on, Web Push configured, a step-up port, `background: false`). */
  module?: Omit<Partial<ConversationModuleOptions>, 'directory'>;
  /** Server-side words, by language (`LocaleService.translate`). */
  locales?: Record<string, Record<string, string>>;
}

export interface ConversationHarness {
  app: INestApplication;
  module: TestingModule;
  dataSource: DataSource;
  api: ConversationApi;
  directory: TestDirectory;
  stepUp: TestStepUp;
  /** The fake Web Push connector: `executed` holds what it was asked to send (`target.address` is the endpoint). */
  push: NotifyFake;
  stream: RecordingStream;
  log: MemoryLog;
  get<T>(token: Type<T> | symbol | string): T;
  http(): ReturnType<typeof request>;
  /** Waits for the module's background work (the notices of the questions). */
  idle(): Promise<void>;
  close(): Promise<void>;
}

/** The test principal of a request (`x-user`): a person's session by default. */
export function as(user: Record<string, unknown> | null): Record<string, string> {
  return user === null ? {} : { 'x-user': JSON.stringify(user) };
}
export const personSession = (id: number, extra: Record<string, unknown> = {}): Record<string, unknown> => ({ id, kind: 'user', admin: false, isHumanSession: true, ...extra });
export const adminSession = (id: number, extra: Record<string, unknown> = {}): Record<string, unknown> => personSession(id, { admin: true, ...extra });

const stream = new RecordingStream();
const locales = { current: new TestLocales() };

/** The log port of the harness: every trace of the module, in memory (`h.log.of(check)`). */
@Injectable()
export class HarnessLog implements ConversationLog {
  static log = new MemoryLog();

  trace(check: string, outcome: ConversationTraceOutcome, fields?: Record<string, string | number | boolean>): void {
    HarnessLog.log.trace(check, outcome, fields);
  }
}

@Module({
  providers: [
    { provide: ModuleConfigService, useValue: { register: () => undefined, getResolvedValue: () => undefined } },
    { provide: CronLockService, useValue: { runIfDue: async () => true, runExclusive: async (_key: string, work: () => Promise<void>) => (await work(), true) } },
    { provide: InstanceRoleService, useValue: { isWorker: () => false } },
    { provide: EventStreamService, useValue: stream },
    { provide: LocaleService, useFactory: () => locales.current },
    HealthContributorRegistry,
  ],
  exports: [ModuleConfigService, CronLockService, InstanceRoleService, EventStreamService, LocaleService, HealthContributorRegistry],
})
class HarnessCommonModule {}

async function createSchema(database: HarnessDatabase, drop: boolean): Promise<void> {
  if (database.type !== 'postgres') return;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Client } = require('pg') as typeof import('pg');
  const client = new Client({ connectionString: database.url });
  await client.connect();
  await client.query(drop ? `DROP SCHEMA IF EXISTS "${database.schema}" CASCADE` : `CREATE SCHEMA IF NOT EXISTS "${database.schema}"`);
  await client.end();
}

function connectionOf(database: HarnessDatabase): Record<string, unknown> {
  return database.type === 'sqlite' ? { type: 'better-sqlite3', database: ':memory:' } : { type: 'postgres', url: database.url, schema: database.schema, extra: { max: 10 } };
}

/** The module's options of the harness: every route family on, Web Push configured with a test pair, a step-up port, no background loops. */
function moduleOptionsOf(options: ConversationHarnessOptions): ConversationModuleOptions {
  const own = options.module ?? {};
  return {
    background: false,
    routes: { tickets: true, channels: true, notify: true, admin: true },
    notify: { appName: 'Harness', webpush: { publicKey: vapidPair().publicKey, secretRef: 'vapid-ref', contact: 'mailto:ops@example.org' } },
    ...own,
    ports: { stepUp: TestStepUp, log: HarnessLog, ...own.ports },
    directory: TestDirectory,
  };
}

/** Swaps the real Web Push connector for a fake that sends nothing anywhere (the subscription routes stay real). */
function fakePush(module: TestingModule): NotifyFake {
  const connectors = module.get(NotifyConnectors, { strict: false });
  const fake = new NotifyFake('webpush', NOTIFY_WEBPUSH_INSTANCE);
  if (connectors.kinds.includes('webpush')) connectors.registry.unregister('webpush', NOTIFY_WEBPUSH_INSTANCE);
  connectors.registry.register(fake);
  return fake;
}

/** Boots the module (see the file comment). Close it with `h.close()` (a Postgres schema is dropped). */
export async function createConversationHarness(options: ConversationHarnessOptions): Promise<ConversationHarness> {
  useTestKeyEnv();
  await loadCoreOnce();
  await createSchema(options.database, false);
  stream.published.length = 0;
  locales.current = new TestLocales(options.locales);
  HarnessLog.log = new MemoryLog();
  const module = await Test.createTestingModule({
    imports: [TypeOrmModule.forRoot({ ...connectionOf(options.database), entities: CONVERSATION_ENTITIES, synchronize: true } as never), ConversationModule.forRoot(moduleOptionsOf(options))],
  })
    .overrideModule(CommonModule)
    .useModule(HarnessCommonModule)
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
  const push = fakePush(module);
  const api = module.get(ConversationApi, { strict: false });
  return {
    app,
    module,
    dataSource: module.get<DataSource>(getDataSourceToken() as never, { strict: false }),
    api,
    directory: TestDirectory.current as TestDirectory,
    stepUp: TestStepUp.current as TestStepUp,
    push,
    stream,
    log: HarnessLog.log,
    get: <T>(token: Type<T> | symbol | string): T => module.get<T>(token as never, { strict: false }),
    http: () => request(app.getHttpServer()),
    idle: () => api.idle(),
    close: async () => {
      await app.close();
      await createSchema(options.database, true);
    },
  };
}

/** Subscribes a browser of `userId` to Web Push (the module's own subscription path) and switches the channel on. */
export async function subscribeBrowser(h: ConversationHarness, userId: number, endpoint = ENDPOINT): Promise<void> {
  const subscription = browserSubscription();
  await h.get(ConversationWebPush).subscribe(userId, { ...subscription, endpoint });
  await h.get(ConversationUserChannels).setEnabled(userId, 'webpush', true);
}

/** Waits for the module's background work. */
export function idle(h: ConversationHarness): Promise<void> {
  return h.idle();
}

/** The endpoints the fake Web Push connector was asked to send to, in order (a Web Push target is the subscription as JSON). */
export function pushedEndpoints(h: ConversationHarness): string[] {
  return h.push.executed.map((executed) => {
    try {
      return String((JSON.parse(executed.target.address) as { endpoint?: unknown }).endpoint);
    } catch {
      return executed.target.address;
    }
  });
}

/** A unique Postgres schema name for a harness. */
export const harnessSchema = (): string => `conv_app_${randomBytes(6).toString('hex')}`;
