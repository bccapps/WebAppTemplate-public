/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Test bench of the notification lot: the services built by hand on a real database (SQLite in memory, or a schema of a THROWAWAY Postgres), the real WASM core
// (`planDelivery`, `project`), fake connectors that send nothing anywhere, a directory and a secret store of the test. Never imported by production code.

import type { Repository } from 'typeorm';
import { generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto';
import type { Connector, ExecuteOutcome, ExecuteRequest } from '../../core/connectors/core/cjs';
import { initFromDirectory } from '../../core/facade/cjs/node';
import type { Notice } from '../../core/types';
import { CONVERSATION_ENTITIES } from '../../conversationEntities';
import { ConvCardHandleEntity } from '../../entities/ConvCardHandleEntity';
import { ConvDeliveryEntity } from '../../entities/ConvDeliveryEntity';
import { ConvUserChannelEntity } from '../../entities/ConvUserChannelEntity';
import { ConversationDeliveryHost } from '../../host/ConversationDeliveryHost';
import { ConversationKeyService } from '../../host/ConversationKeyService';
import { ConversationSecrets } from '../../host/ConversationSecrets';
import { ConversationUserChannels } from '../../host/ConversationUserChannels';
import { PressBindings } from '../../host/pressBindings';
import type { ConversationRuntimeOptions } from '../../conversationOptions';
import type { ConversationDirectory, ConversationPrefs } from '../../ports';
import { DEFAULT_PARTICIPANT_RULE } from '../../tickets/ticketPorts';
import { FakeSecretStore } from '../../testing/telegramRig.testkit';
import { fixedConfig, MemoryLog, openDatabase, useTestKeyEnv, type HarnessDatabase, type OpenDatabase } from '../../testing/conversationHarness';
import { ConvNoticeEntity } from '../entities/ConvNoticeEntity';
import { ConvNotifyTargetEntity } from '../entities/ConvNotifyTargetEntity';
import { ConvUserPrefEntity } from '../entities/ConvUserPrefEntity';
import { ConvWebPushSubscriptionEntity } from '../entities/ConvWebPushSubscriptionEntity';
import { ConversationNoticeInbox } from '../ConversationNoticeInbox';
import { ConversationNotifier } from '../ConversationNotifier';
import { ConversationNotifyChannels } from '../ConversationNotifyChannels';
import { ConversationNotifyErasure } from '../ConversationNotifyErasure';
import { ConversationNotifyMaintenance } from '../ConversationNotifyMaintenance';
import { ConversationNotifyMigration } from '../ConversationNotifyMigration';
import { ConversationNotifyPrefs } from '../ConversationNotifyPrefs';
import { ConversationNotifyPrefsView } from '../ConversationNotifyPrefsView';
import { ConversationNotifyTargets } from '../ConversationNotifyTargets';
import { ConversationWebPush } from '../ConversationWebPush';
import { NotifyConnectors } from '../NotifyConnectors';
import { NotifyKeys } from '../NotifyKeys';
import { NotifySecretReader } from '../NotifySecretReader';
import { NOTIFY_EMAIL_INSTANCE, NOTIFY_WEBPUSH_INSTANCE, WEBHOOK_INSTANCES, type NotifyChannel } from '../notifyConstants';
import { NotifyTargetResolver } from '../notifyContext';
import { CONVERSATION_NOTIFY_ENTITIES } from '../notifyEntities';
import { resolveNotifyOptions, type ConversationNotifyOptions, type ResolvedNotifyOptions } from '../notifyOptions';
import { corePlanner, type NoticePlanner } from '../notifyPlanner';

/** Every table the lot touches; a Set, so the list stays right once the module's own entity list includes the lot's. */
export const NOTIFY_TEST_ENTITIES: Function[] = [...new Set<Function>([...CONVERSATION_ENTITIES, ...CONVERSATION_NOTIFY_ENTITIES])];

let wasm: Promise<unknown> | null = null;
/** Loads the WASM core once per process (the planner and the projection need it). */
export function loadCoreOnce(): Promise<unknown> {
  wasm ??= initFromDirectory();
  return wasm;
}

export function openNotifyDatabase(database: HarnessDatabase): Promise<OpenDatabase> {
  return openDatabase(database, NOTIFY_TEST_ENTITIES);
}

/** 2026-11-30 23:30 UTC: inside the quiet window 22:00-07:00 of a person in UTC. */
export const NIGHT = Date.UTC(2026, 10, 30, 23, 30);
/** 2026-11-30 12:00 UTC: outside it. */
export const NOON = Date.UTC(2026, 10, 30, 12, 0);

export const notice = (overrides: Partial<Notice> = {}): Notice => ({ noticeType: 'test.event', source: 'test', category: 'info', title: { raw: 'Hello' }, ...overrides });

/** A real P-256 key pair in the shapes Web Push uses: the public point and the private scalar, both base64url. */
export function vapidPair(): { publicKey: string; privateKey: string } {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pub = publicKey.export({ format: 'jwk' }) as { x: string; y: string };
  const priv = privateKey.export({ format: 'jwk' }) as { d: string };
  const point = Buffer.concat([Buffer.from([4]), Buffer.from(pub.x, 'base64url'), Buffer.from(pub.y, 'base64url')]);
  return { publicKey: point.toString('base64url'), privateKey: priv.d };
}

/** A browser subscription on an allowed push host, with keys of the right shape (a real point, 16 bytes of secret). */
export function browserSubscription(label: string = randomUUID()): { endpoint: string; p256dh: string; auth: string } {
  return { endpoint: `https://fcm.googleapis.com/fcm/send/${label}`, p256dh: vapidPair().publicKey, auth: randomBytes(16).toString('base64url') };
}

/** The app's directory: who is active, who administers, languages, verified addresses. */
export class FakeDirectory implements ConversationDirectory {
  active = new Set<number>([1, 2, 3, 7, 8, 9]);
  admins = new Set<number>();
  locales = new Map<number, string>();
  emails = new Map<number, string>();
  failing = new Set<number>();

  async isActive(userId: number): Promise<boolean> {
    if (this.failing.has(userId)) throw new Error('directory down');
    return this.active.has(userId);
  }

  async isAdmin(userId: number): Promise<boolean> {
    return this.admins.has(userId);
  }

  async localeOf(userId: number): Promise<string | null> {
    return this.locales.get(userId) ?? null;
  }

  async verifiedEmailOf(userId: number): Promise<string | null> {
    return this.emails.get(userId) ?? null;
  }
}

/** A connector that sends nothing anywhere: it records what `execute` received and answers what the script says (default `sent`). */
export class NotifyFake implements Connector {
  readonly profile: string;
  readonly executed: ExecuteRequest[] = [];
  script: ((request: ExecuteRequest) => ExecuteOutcome | undefined) | null = null;

  constructor(
    readonly channel: NotifyChannel,
    readonly instance: string,
  ) {
    this.profile = channel;
  }

  verifyWebhook(): never {
    throw new Error('not used');
  }

  parseUpdate(): never {
    throw new Error('not used');
  }

  async execute(request: ExecuteRequest): Promise<ExecuteOutcome> {
    this.executed.push(request);
    return this.script?.(request) ?? { result: { status: 'sent' }, sent: [request.key] };
  }
}

/** `common`'s live stream, recorded (or failing on demand). */
export class FakeStream {
  published: Array<{ topic: string; event: { type: string; id?: string }; audience: { userId?: number } }> = [];
  failing = false;

  publish(topic: string, event: { type: string; id?: string }, audience: { userId?: number }): void {
    if (this.failing) throw new Error('stream down');
    this.published.push({ topic, event, audience });
  }
}

export interface NotifyRig {
  stream: FakeStream;
  db: OpenDatabase;
  log: MemoryLog;
  directory: FakeDirectory;
  secretStore: FakeSecretStore;
  options: ResolvedNotifyOptions;
  userChannels: ConversationUserChannels;
  prefs: ConversationNotifyPrefs;
  webpush: ConversationWebPush;
  targets: ConversationNotifyTargets;
  inbox: ConversationNoticeInbox;
  channels: ConversationNotifyChannels;
  view: ConversationNotifyPrefsView;
  connectors: NotifyConnectors;
  notifier: ConversationNotifier;
  migration: ConversationNotifyMigration;
  erasure: ConversationNotifyErasure;
  maintenance: ConversationNotifyMaintenance;
  resolver: NotifyTargetResolver;
  fakes: Record<'webpush' | 'email' | 'webhookUser' | 'webhookAdmin', NotifyFake>;
  repos: {
    notices: Repository<ConvNoticeEntity>;
    subs: Repository<ConvWebPushSubscriptionEntity>;
    deliveries: Repository<ConvDeliveryEntity>;
  };
}

export interface NotifyRigOptions {
  notify?: ConversationNotifyOptions;
  planner?: NoticePlanner;
  prefsPort?: ConversationPrefs | null;
}

/**
 * The lot on `db`: services, a real `ConversationDeliveryHost` on the module's `conv_delivery` (target from the notifier, through `NotifyTargetResolver`) and fake
 * connectors registered for the three channels (`webpush` / `email` / `webhook` user + admin). A second rig on the same database is another worker.
 */
export function buildNotifyRig(db: OpenDatabase, rigOptions: NotifyRigOptions = {}): NotifyRig {
  useTestKeyEnv();
  const log = new MemoryLog();
  const directory = new FakeDirectory();
  const secretStore = new FakeSecretStore();
  // The services see the app's options (the channels are configured); the connectors are the fakes below, so the real ones are not built.
  const options = resolveNotifyOptions({ webpush: { publicKey: vapidPair().publicKey, secretRef: 'vapid-ref', contact: 'mailto:ops@example.org' }, ...rigOptions.notify });
  const repo = <T extends object>(entity: new () => T) => db.dataSource.getRepository(entity);
  const keys = new ConversationKeyService();
  const resolver = new NotifyTargetResolver();
  const host = new ConversationDeliveryHost(repo(ConvDeliveryEntity), repo(ConvCardHandleEntity), keys, new PressBindings(), fixedConfig(), log, resolver, null);
  const userChannels = new ConversationUserChannels(repo(ConvUserChannelEntity), log);
  const prefs = new ConversationNotifyPrefs(repo(ConvUserPrefEntity), log, rigOptions.prefsPort ?? null);
  const webpush = new ConversationWebPush(repo(ConvWebPushSubscriptionEntity), userChannels, log, options);
  const targets = new ConversationNotifyTargets(repo(ConvNotifyTargetEntity), log);
  const stream = new FakeStream();
  const inbox = new ConversationNoticeInbox(repo(ConvNoticeEntity), log, options, stream as never);
  const secrets = new ConversationSecrets(secretStore, log);
  const reader = new NotifySecretReader(secrets, secretStore, log, options);
  const connectors = new NotifyConnectors(host, resolveNotifyOptions({}), log, null, new NotifyKeys(), reader);
  const fakes = {
    webpush: new NotifyFake('webpush', NOTIFY_WEBPUSH_INSTANCE),
    email: new NotifyFake('email', NOTIFY_EMAIL_INSTANCE),
    webhookUser: new NotifyFake('webhook', WEBHOOK_INSTANCES.user),
    webhookAdmin: new NotifyFake('webhook', WEBHOOK_INSTANCES.admin),
  };
  connectors.registry.register(fakes.webpush);
  connectors.registry.register(fakes.email);
  connectors.registry.register(fakes.webhookUser, { default: true });
  connectors.registry.register(fakes.webhookAdmin);
  (connectors.kinds as NotifyChannel[]).push('webpush', 'email', 'webhook');
  const channels = new ConversationNotifyChannels(userChannels, webpush, targets, connectors, directory);
  const runtime = { background: false, kitTickets: true, tickets: null, participants: DEFAULT_PARTICIPANT_RULE } as ConversationRuntimeOptions;
  const notifier = new ConversationNotifier(inbox, prefs, webpush, channels, connectors, directory, runtime, options, rigOptions.planner ?? corePlanner, log, null);
  return {
    stream,
    db,
    log,
    directory,
    secretStore,
    options,
    userChannels,
    prefs,
    webpush,
    targets,
    inbox,
    channels,
    view: new ConversationNotifyPrefsView(prefs, channels, webpush),
    connectors,
    notifier,
    migration: new ConversationNotifyMigration(webpush, prefs, targets),
    erasure: new ConversationNotifyErasure(inbox, prefs, webpush, targets),
    maintenance: new ConversationNotifyMaintenance(inbox, { runIfDue: async () => true } as never, { isWorker: () => false } as never, runtime, options, log),
    resolver,
    fakes,
    repos: { notices: repo(ConvNoticeEntity), subs: repo(ConvWebPushSubscriptionEntity), deliveries: repo(ConvDeliveryEntity) },
  };
}

/** Makes `kind` a channel the person can be reached on: switched on, with what it needs (a subscription, a verified address, a webhook target). */
export async function makeReady(rig: NotifyRig, userId: number, kinds: readonly NotifyChannel[], now = NOON): Promise<void> {
  for (const kind of kinds) {
    if (kind === 'webpush') await rig.webpush.subscribe(userId, browserSubscription(), now);
    if (kind === 'email') await rig.targets.setEmail(userId, `user${userId}@example.org`, now);
    if (kind === 'webhook') await rig.targets.setWebhook(userId, `https://hooks.example.org/in/${userId}`, `ref-${userId}`, { admin: false, verified: true }, now);
    await rig.userChannels.setEnabled(userId, kind, true, now);
  }
}
