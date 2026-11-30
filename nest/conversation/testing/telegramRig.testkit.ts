/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Test bench of the Telegram lot: a fake Bot API (an `HttpClient`, no network), a secret store with the exact owner / purpose rule, and the lot's services
// built by hand on a real database (one rig = one process; two rigs on one database and one Bot API = two workers). Never imported by production code.

import type { InstanceRoleService } from '../../common/services/InstanceRoleService';
import type { HttpClient, HttpRequest, HttpResponse } from '../core/connectors/core/cjs';
import { CONVERSATION_ENTITIES } from '../conversationEntities';
import type { ConversationRuntimeOptions } from '../conversationOptions';
import type { DeliverRequest } from '../core/kits/nest';
import { ConvCardHandleEntity } from '../entities/ConvCardHandleEntity';
import { ConvChannelLinkEntity } from '../entities/ConvChannelLinkEntity';
import { ConvConnectorStateEntity } from '../entities/ConvConnectorStateEntity';
import { ConvDeliveryEntity } from '../entities/ConvDeliveryEntity';
import { ConvLinkCodeEntity } from '../entities/ConvLinkCodeEntity';
import { ConvMessageRefEntity } from '../entities/ConvMessageRefEntity';
import { ConversationCardResolver } from '../host/ConversationCardResolver';
import { ConversationConnectors } from '../host/ConversationConnectors';
import { ConversationDeliveryHost } from '../host/ConversationDeliveryHost';
import { ConversationKeyService } from '../host/ConversationKeyService';
import { ConversationSecrets } from '../host/ConversationSecrets';
import { loadConversationCore, type LoadedCore } from '../host/loadConversationCore';
import { PressBindings } from '../host/pressBindings';
import { ConversationLinkMaintenance } from '../links/ConversationLinkMaintenance';
import { ConversationLinkService } from '../links/ConversationLinkService';
import { ConversationLinkListeners } from '../links/linkListeners';
import { ConversationMessageRefs } from '../links/ConversationMessageRefs';
import { ConversationTelegramTargets } from '../links/ConversationTelegramTargets';
import { CoreLinkRules } from '../links/CoreLinkRules';
import { participantOfUser } from '../links/participants';
import { DEFAULT_PARTICIPANT_RULE, type ConversationParticipantRule } from '../tickets/ticketPorts';
import type { ConversationSecretKind, ConversationSecretStore, ConversationTargetResolver, ResolvedDelivery } from '../ports';
import { ConnectorStateStore } from '../telegram/ConnectorStateStore';
import { ConversationTelegramMigration } from '../telegram/ConversationTelegramMigration';
import { TELEGRAM_CHANNEL, TELEGRAM_PRESS_RULE } from '../telegram/telegramConstants';
import { resolveTelegramOptions, type TelegramBotSource, type TelegramRuntimeOptions } from '../telegram/telegramOptions';
import { TelegramFleet } from '../telegram/TelegramFleet';
import { TelegramLinkStartHandler } from '../telegram/TelegramLinkStartHandler';
import { TelegramUpdateRouter } from '../telegram/TelegramUpdateRouter';
import { fixedConfig, MemoryLog, openDatabase, TEST_MASTER_KEY, type HarnessDatabase, type OpenDatabase } from './conversationHarness';

/** Every table the lot touches (the module's own: the Telegram lot's four are part of the host's). */
export const TELEGRAM_TEST_ENTITIES = CONVERSATION_ENTITIES;

export function openTelegramDatabase(database: HarnessDatabase): Promise<OpenDatabase> {
  return openDatabase(database, TELEGRAM_TEST_ENTITIES);
}

/** A bot token built at run time (never a literal that looks like one in the source). */
export function fakeToken(botId: string): string {
  return `${botId}:${'Fake'}${'k'.repeat(30)}`;
}

/** The secret part of a token (what must never leave). */
export const secretPartOf = (token: string): string => token.slice(token.indexOf(':') + 1);

interface StoredSecret {
  owner: number | null;
  kind: string;
  value: string;
}

/** The app's secret store, with the contract's rule: the owner EXACT (`null` is the operator's, never a wildcard) and the purpose exact; anything else throws. */
export class FakeSecretStore implements ConversationSecretStore {
  private readonly secrets = new Map<string, StoredSecret>();

  put(ref: string, owner: number | null, value: string, kind: ConversationSecretKind = 'telegram.botToken'): void {
    this.secrets.set(ref, { owner, kind, value });
  }

  async reveal(ref: string, ownerUserId: number | null, kind: ConversationSecretKind): Promise<string> {
    const found = this.secrets.get(ref);
    if (found === undefined || found.owner !== ownerUserId || found.kind !== kind) throw new Error('refused');
    return found.value;
  }
}

type RawUpdate = Record<string, unknown>;

export interface BotApiCall {
  bot: string;
  method: string;
  payload: Record<string, unknown>;
}

/** The Telegram server as the connectors see it: queued updates per bot (confirmed ones, below the `offset` of a `getUpdates`, are dropped, like the real one), scripted failures, sent messages. */
export class FakeBotApi implements HttpClient {
  readonly calls: BotApiCall[] = [];
  /** The `getUpdates` calls that were in flight at the same time, per bot (a second one is two pollers). */
  maxConcurrentPolls = new Map<string, number>();
  private readonly inflight = new Map<string, number>();
  private readonly queues = new Map<string, RawUpdate[]>();
  private readonly failures: Array<{ bot: string; method: string; status: number; body: string }> = [];
  private readonly messageIds = new Map<string, number>();
  /** Runs inside `getUpdates` before it answers: a spec makes a poll slow (another worker takes the lease meanwhile). */
  onPoll: ((bot: string) => Promise<void>) | null = null;

  push(bot: string, ...updates: RawUpdate[]): void {
    this.queues.set(bot, [...(this.queues.get(bot) ?? []), ...updates]);
  }

  failNext(bot: string, method: string, status: number, body: string = '{"ok":false}'): void {
    this.failures.push({ bot, method, status, body });
  }

  callsOf(bot: string, method: string): BotApiCall[] {
    return this.calls.filter((call) => call.bot === bot && call.method === method);
  }

  async request(request: HttpRequest): Promise<HttpResponse> {
    const match = /^https:\/\/api\.telegram\.org\/bot([0-9]+):[A-Za-z0-9_-]+\/([A-Za-z]+)$/.exec(request.url);
    if (match === null) return { status: 404, body: '{"ok":false}', headers: {} };
    const [, bot, method] = match;
    const payload = request.body === undefined ? {} : (JSON.parse(request.body) as Record<string, unknown>);
    this.calls.push({ bot, method, payload });
    const failure = this.failures.findIndex((entry) => entry.bot === bot && entry.method === method);
    if (failure >= 0) {
      const [scripted] = this.failures.splice(failure, 1);
      return { status: scripted.status, body: scripted.body, headers: {} };
    }
    return { status: 200, body: JSON.stringify({ ok: true, result: await this.answer(bot, method, payload) }), headers: {} };
  }

  private async answer(bot: string, method: string, payload: Record<string, unknown>): Promise<unknown> {
    if (method === 'getUpdates') return this.poll(bot, typeof payload.offset === 'number' ? payload.offset : 0);
    if (method === 'getMe') return { id: Number(bot), is_bot: true, username: `bot_${bot}` };
    if (method === 'sendMessage') {
      const next = (this.messageIds.get(bot) ?? 100) + 1;
      this.messageIds.set(bot, next);
      return { message_id: next };
    }
    return true;
  }

  private async poll(bot: string, offset: number): Promise<unknown> {
    const running = (this.inflight.get(bot) ?? 0) + 1;
    this.inflight.set(bot, running);
    this.maxConcurrentPolls.set(bot, Math.max(this.maxConcurrentPolls.get(bot) ?? 0, running));
    try {
      if (this.onPoll !== null) await this.onPoll(bot);
      const queue = (this.queues.get(bot) ?? []).filter((update) => (update.update_id as number) >= offset);
      this.queues.set(bot, queue);
      return queue.map((update) => ({ ...update }));
    } finally {
      this.inflight.set(bot, running - 1);
    }
  }
}

/** A private-chat text message (`/start <code>` is a text message too). */
export function textUpdate(updateId: number, personId: number, text: string, extra: RawUpdate = {}): RawUpdate {
  return { update_id: updateId, message: { message_id: updateId + 1000, date: 1_800_000_000, text, from: { id: personId, is_bot: false, language_code: 'fr', username: `person${personId}` }, chat: { id: personId, type: 'private' }, ...extra } };
}

/** A button press on message `messageId` of the person's private chat. */
export function pressUpdate(updateId: number, personId: number, messageId: number, data: string): RawUpdate {
  return { update_id: updateId, callback_query: { id: `cb${updateId}`, from: { id: personId, is_bot: false }, message: { message_id: messageId, chat: { id: personId, type: 'private' } }, data } };
}

export class Clock {
  constructor(public now: number = Date.now()) {}
  readonly read = (): number => this.now;
}

/** The address book of the rig's delivery host: the link tables, like an app's resolver would use them. */
export class RigTargets implements ConversationTargetResolver {
  /** When true the resolver names no instance (the registry then needs a live explicit default). */
  omitInstance = false;

  constructor(private readonly telegram: ConversationTelegramTargets) {}

  async resolve(request: DeliverRequest): Promise<ResolvedDelivery | undefined> {
    const address = await this.telegram.addressOfParticipant(request.recipient);
    if (address === undefined) return undefined;
    const delivery = this.telegram.deliveryOf(address, { conversationId: 'q:test:1', cards: { conversationId: 'q:test:1', ticketId: 'ticket-1' }, buttonsExpireAt: Date.now() + 3_600_000 });
    if (!this.omitInstance) return delivery;
    const { instance: _named, ...undirected } = delivery;
    return undirected;
  }
}

export interface TelegramRig {
  db: OpenDatabase;
  api: FakeBotApi;
  secrets: FakeSecretStore;
  log: MemoryLog;
  clock: Clock;
  keys: ConversationKeyService;
  bindings: PressBindings;
  connectors: ConversationConnectors;
  cards: ConversationCardResolver;
  states: ConnectorStateStore;
  rules: CoreLinkRules;
  listeners: ConversationLinkListeners;
  links: ConversationLinkService;
  messageRefs: ConversationMessageRefs;
  maintenance: ConversationLinkMaintenance;
  targets: ConversationTelegramTargets;
  book: RigTargets;
  router: TelegramUpdateRouter;
  fleet: TelegramFleet;
  migration: ConversationTelegramMigration;
  options: TelegramRuntimeOptions;
}

export interface RigOptions {
  api?: FakeBotApi;
  secrets?: FakeSecretStore;
  log?: MemoryLog;
  clock?: Clock;
  /** Overrides of the resolved options (the lease is clamped to 60 s by `resolveTelegramOptions`: a spec may go lower). */
  options?: Partial<TelegramRuntimeOptions>;
  /** The app's bot list (`telegram.bots`); none by default. */
  source?: TelegramBotSource;
  /** The module's `background` option (the poll loops); off by default. */
  background?: boolean;
  /** The module's `participants` option; the default `u:<userId>` rule when absent. */
  participants?: ConversationParticipantRule;
}

let loaded: Promise<LoadedCore> | null = null;

/** The real WASM core, loaded once per Jest worker (the link rules are the core's). */
export function realCore(): Promise<LoadedCore> {
  loaded ??= loadConversationCore(new MemoryLog());
  return loaded;
}

/** The lot's services on `db`, with the real core and the fake Bot API. A second rig on the same `db` and `api` is another worker (its own registry, fleet, lease owner). */
export async function buildTelegramRig(db: OpenDatabase, rigOptions: RigOptions = {}): Promise<TelegramRig> {
  process.env.CRYPT_DB_MASTER_KEY = TEST_MASTER_KEY;
  const api = rigOptions.api ?? new FakeBotApi();
  const secrets = rigOptions.secrets ?? new FakeSecretStore();
  const log = rigOptions.log ?? new MemoryLog();
  const clock = rigOptions.clock ?? new Clock();
  const options: TelegramRuntimeOptions = { ...resolveTelegramOptions(), ...rigOptions.options };
  const runtime: Pick<ConversationRuntimeOptions, 'background' | 'participants'> = { background: rigOptions.background ?? false, participants: rigOptions.participants ?? DEFAULT_PARTICIPANT_RULE };
  const repo = <T extends object>(entity: new () => T) => db.dataSource.getRepository(entity);
  const keys = new ConversationKeyService();
  const bindings = new PressBindings().register(TELEGRAM_CHANNEL, TELEGRAM_PRESS_RULE);
  const states = new ConnectorStateStore(repo(ConvConnectorStateEntity));
  const rules = new CoreLinkRules(await realCore());
  const listeners = new ConversationLinkListeners();
  const links = new ConversationLinkService(repo(ConvChannelLinkEntity), repo(ConvLinkCodeEntity), repo(ConvCardHandleEntity), rules, listeners, options, log, runtime);
  const messageRefs = new ConversationMessageRefs(repo(ConvMessageRefEntity), keys);
  const maintenance = new ConversationLinkMaintenance(messageRefs, links, options);
  // The delivery host needs the address book, which needs the registry, which needs the host: the registry is built first, the book reads it lazily.
  const bookHolder: { book: RigTargets | null } = { book: null };
  const lazyTargets: ConversationTargetResolver = { resolve: (request) => (bookHolder.book as RigTargets).resolve(request) };
  const host = new ConversationDeliveryHost(repo(ConvDeliveryEntity), repo(ConvCardHandleEntity), keys, bindings, fixedConfig({ leaseMs: 60_000 }), log, lazyTargets);
  const connectors = new ConversationConnectors(host, keys, log);
  const targets = new ConversationTelegramTargets(links, connectors, runtime);
  const book = new RigTargets(targets);
  bookHolder.book = book;
  const cards = new ConversationCardResolver(repo(ConvCardHandleEntity), keys, bindings);
  const router = new TelegramUpdateRouter(new TelegramLinkStartHandler(links), links, connectors, cards, log);
  const secretReader = new ConversationSecrets(secrets, log);
  const role = { isWorker: () => true } as unknown as InstanceRoleService;
  const fleet = new TelegramFleet(connectors, secretReader, states, router, keys, options, runtime, log, role, api, null, rigOptions.source ?? null);
  fleet.clock = clock.read;
  const migration = new ConversationTelegramMigration(repo(ConvChannelLinkEntity), keys, states, messageRefs, log, options);
  return { db, api, secrets, log, clock, keys, bindings, connectors, cards, states, rules, listeners, links, messageRefs, maintenance, targets, book, router, fleet, migration, options };
}

/** Seeds a bot's token in the secret store and returns its spec; `botId` is the public id. */
export function seedBot(rig: Pick<TelegramRig, 'secrets'>, botId: string, ownerUserId: number | null, username?: string): { secretRef: string; ownerUserId: number | null; username?: string } {
  const secretRef = `secret-${botId}`;
  rig.secrets.put(secretRef, ownerUserId, fakeToken(botId));
  return { secretRef, ownerUserId, ...(username === undefined ? {} : { username }) };
}

/** A `DeliverRequest` to the participant of `userId` on Telegram, with one signed button when `buttons`. */
export function telegramDelivery(userId: number, overrides: { key?: string; buttons?: boolean } = {}): DeliverRequest {
  return {
    requestId: 1,
    channel: TELEGRAM_CHANNEL,
    recipient: participantOfUser(userId),
    key: overrides.key ?? 't:ticket-1',
    edit: false,
    plan: {
      markup: 'plain',
      chunks: ['hello'],
      buttons: overrides.buttons === true ? [{ id: 'approve', label: 'Approve', style: 'primary', row: 0, source: { type: 'question' }, index: 0 }] : [],
      fallbackReplies: [],
      attachments: [],
    },
  } as unknown as DeliverRequest;
}
