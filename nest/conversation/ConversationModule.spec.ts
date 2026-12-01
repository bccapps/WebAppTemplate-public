/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The plugin factory and the module booted on a real database (SQLite in memory) with the real WASM core, with and without the app's own
// ticket store: the kit's host, the connector registry and the services are wired and usable; `CommonModule` is replaced by fakes.
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { Injectable, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getDataSourceToken, TypeOrmModule } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { CommonModule } from '../common/CommonModule';
import { PluginOptionsError, pluginModules } from '../common/plugins/resolvePlugins';
import { CronLockService } from '../common/services/CronLockService';
import { HealthContributorRegistry } from '../common/services/HealthContributorRegistry';
import { InstanceRoleService } from '../common/services/InstanceRoleService';
import { ModuleConfigService } from '../common/services/ModuleConfigService';
import { CONVERSATION_KIT_OPTIONS, ConversationHost, ConversationStore, TickScheduler, TypeOrmTicketStore, type TicketStore } from './core/kits/nest';
import { ConversationChannelsController } from './channels/ConversationChannelsController';
import { ConversationConfig } from './ConversationConfig';
import { ConversationModule } from './ConversationModule';
import { CONVERSATION_ENTITIES, CONVERSATION_ENTITIES_WITHOUT_TICKETS } from './conversationEntities';
import { ConversationCardResolver } from './host/ConversationCardResolver';
import { ConversationConnectors } from './host/ConversationConnectors';
import { ConversationErasure } from './host/ConversationErasure';
import { ConversationIndexRetention } from './host/ConversationIndexRetention';
import { ConversationRegistry } from './host/ConversationRegistry';
import { ConversationSecrets } from './host/ConversationSecrets';
import { ConversationLinkMaintenance } from './links/ConversationLinkMaintenance';
import { ConversationLinkService } from './links/ConversationLinkService';
import { TelegramFleet } from './telegram/TelegramFleet';
import { ChannelProviders } from './channels/ChannelProviders';
import { ConversationTicketMaintenance } from './host/ConversationTicketMaintenance';
import { PressBindings } from './host/pressBindings';
import { plugin } from './plugin';
import { CONVERSATION_CORE, CONVERSATION_DIRECTORY, CONVERSATION_STEP_UP, type ConversationLog } from './ports';
import { FakeConnector, MemoryLog, useTestKeyEnv } from './testing/conversationHarness';
import { hasSqliteDriver } from './testing/sqliteDriver';
import { ConversationAnswerProofs } from './tickets/ConversationAnswerProofs';
import { ConversationNoticeInbox } from './notify/ConversationNoticeInbox';
import { ConversationNotifier } from './notify/ConversationNotifier';
import { ConversationNotifyController } from './notify/ConversationNotifyController';
import { ConversationNotifyMaintenance } from './notify/ConversationNotifyMaintenance';
import { ConversationNotifyPrefs } from './notify/ConversationNotifyPrefs';
import { ConversationWebPush } from './notify/ConversationWebPush';
import { NotifyConnectors } from './notify/NotifyConnectors';
import { ConversationTicketService } from './tickets/ConversationTicketService';
import { ConversationApi } from './api/ConversationApi';
import { ConversationApiHandlers } from './api/ConversationApiHandlers';
import { CONVERSATION_HUMAN_SESSION, StandardHumanSession } from './tickets/ticketPorts';

/** The host's own tables: the delivery lot's, Telegram's four and the notifications' four. */
const HOST_TABLES = ['conv_card_handle', 'conv_channel_link', 'conv_connector_state', 'conv_conversation', 'conv_conversation_account', 'conv_delivery', 'conv_link_code', 'conv_message_ref', 'conv_notice', 'conv_notify_target', 'conv_user_channel', 'conv_user_pref', 'conv_webpush_subscription'];

/** The kit's resolved options, as far as these specs read them (the handlers the kit was given). */
interface KitOptionsLike {
  handlers?: { consumeProof?: (request: unknown, context: unknown) => Promise<boolean> };
}

@Injectable()
class Directory {
  async isActive(): Promise<boolean> { return true; }
  async isAdmin(): Promise<boolean> { return false; }
}

@Injectable()
class AppLog implements ConversationLog {
  static readonly log = new MemoryLog();
  trace(check: string, outcome: 'ok' | 'violation' | 'info', fields?: Record<string, string | number | boolean>): void { AppLog.log.trace(check, outcome, fields); }
}

@Injectable()
class AppHandlers {
  static built = 0;
  constructor(readonly host: ConversationHost) { AppHandlers.built += 1; }
  async checkAnswer(): Promise<{ type: 'allow' }> { return { type: 'allow' }; }
}

@Injectable()
class AppTicketStore implements TicketStore {
  async write(): Promise<never> { throw new Error('unused'); }
  async read(): Promise<null> { return null; }
}

@Module({ providers: [{ provide: ModuleConfigService, useValue: { register: () => undefined, getResolvedValue: () => undefined } }, { provide: CronLockService, useValue: { runIfDue: async () => true } }, { provide: InstanceRoleService, useValue: { isWorker: () => false } }, HealthContributorRegistry], exports: [ModuleConfigService, CronLockService, InstanceRoleService, HealthContributorRegistry] })
class FakeCommonModule {}

async function boot(options: Parameters<typeof ConversationModule.forRoot>[0], entities: Function[]) {
  useTestKeyEnv();
  const module = await Test.createTestingModule({
    imports: [TypeOrmModule.forRoot({ type: 'better-sqlite3', database: ':memory:', entities, synchronize: true }), ConversationModule.forRoot({ background: false, ...options })],
  })
    .overrideModule(CommonModule)
    .useModule(FakeCommonModule)
    .compile();
  await module.init();
  return module;
}

let current: Awaited<ReturnType<typeof boot>> | undefined;
afterEach(async () => {
  await current?.close();
  current = undefined;
});

describe('plugin', () => {
  it('is a factory that requires the directory, registers the module globally, and can be turned off', () => {
    expect(() => pluginModules(plugin, {})).toThrow(PluginOptionsError);
    expect(() => pluginModules(plugin, { conversation: {} })).toThrow(/missing: directory/);
    const [registered] = pluginModules(plugin, { conversation: { directory: Directory } }) as Array<{ module: unknown; global: boolean }>;
    expect(registered.module).toBe(ConversationModule);
    expect(registered.global).toBe(true);
    expect(pluginModules(plugin, { conversation: false })).toEqual([]);
    expect(plugin.id).toBe('conversation');
  });

  it('forRoot refuses to be built without a directory', () => {
    expect(() => ConversationModule.forRoot({} as never)).toThrow('needs a `directory`');
  });
});

(hasSqliteDriver ? describe : describe.skip)('ConversationModule booted on SQLite with the real core', () => {
  it('wires the kit, the registry, the services and the ports, with the module\'s own tables (kit tickets on vcc_ticket)', async () => {
    current = await boot({ directory: Directory, ports: { log: AppLog }, handlers: AppHandlers }, CONVERSATION_ENTITIES);
    const get = <T>(token: unknown): T => current!.get<T>(token as never, { strict: false });
    expect(get<{ versions: { coreApi: number } }>(CONVERSATION_CORE).versions.coreApi).toBe(1);
    expect(get(ConversationHost)).toBeInstanceOf(ConversationHost);
    expect(get(TickScheduler)).toBeInstanceOf(TickScheduler);
    expect(get(ConversationStore)).toBeInstanceOf(ConversationStore);
    expect(get<ConversationConnectors>(ConversationConnectors).registry).toBeDefined();
    for (const service of [ConversationCardResolver, ConversationSecrets, ConversationTicketMaintenance, PressBindings, ConversationConfig]) expect(get(service)).toBeInstanceOf(service);
    expect(get(CONVERSATION_DIRECTORY)).toBeInstanceOf(Directory);
    expect(get(CONVERSATION_STEP_UP)).toBeNull();
    // The app's own log port got the loaded trace. Its handlers class is built by Nest like any provider, and it injects the very host the kit
    // built from the handlers' own options (no dependency cycle: the kit gets forwarders, resolved at their first call).
    expect(AppLog.log.of('conversation.core.loaded')).toMatchObject([{ outcome: 'ok' }]);
    // `checks.conversation` of the health route: registered in `common`'s registry at start-up, whatever else provides HEALTH_CONTRIBUTORS.
    const [health] = get<HealthContributorRegistry>(HealthContributorRegistry).all();
    expect(health.key).toBe('conversation');
    expect(health.check()).toMatchObject({ status: 'ok', coreApi: get<{ versions: { coreApi: number } }>(CONVERSATION_CORE).versions.coreApi });
    expect(AppHandlers.built).toBe(1);
    expect(get<AppHandlers>(AppHandlers).host).toBe(get(ConversationHost));
    const tables = (await current.get<DataSource>(getDataSourceToken() as never, { strict: false }).query("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")) as Array<{ name: string }>;
    expect(tables.map((table) => table.name).sort()).toEqual([...HOST_TABLES, 'vcc_conversation_snapshot', 'vcc_ticket']);
  });

  it('a conversation opens and takes an input through the booted host, and the connector registry delivers through the module\'s delivery host', async () => {
    current = await boot({ directory: Directory, ports: { log: AppLog } }, CONVERSATION_ENTITIES);
    const connectors = current.get(ConversationConnectors, { strict: false });
    const connector = new FakeConnector();
    connectors.register(connector);
    expect(connectors.registry.connectorFor('test')).toBeDefined();
    expect((await connectors.registry.deliver({ requestId: 1, channel: 'test', recipient: 'u1', key: 't:x', edit: false, plan: { markup: 'plain', chunks: ['hi'], buttons: [], fallbackReplies: [], attachments: [] } } as never)).code).toBe('NO_TARGET');
    expect(connector.executed).toHaveLength(0);
    expect(() => connectors.register(new FakeConnector())).toThrow(/already registered/);
    // Several instances of one channel (the operator's bot and personal ones): the registry is keyed by (channel, instance).
    connectors.register(new FakeConnector({ instance: 'bot2' }));
    expect(connectors.registry.instances('test')).toEqual(['bot1', 'bot2']);
    expect(connectors.unregister('test', 'bot2')).toBe(true);
    expect(connectors.unregister('test', 'bot2')).toBe(false);
  });

  it('with the app\'s own ticket store: no vcc_ticket registered, the kit uses the app\'s store, maintenance skips tickets', async () => {
    current = await boot({ directory: Directory, ports: { log: AppLog }, ticketStore: AppTicketStore }, CONVERSATION_ENTITIES_WITHOUT_TICKETS);
    const tables = (await current.get<DataSource>(getDataSourceToken() as never, { strict: false }).query("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")) as Array<{ name: string }>;
    expect(tables.map((table) => table.name).sort()).toEqual([...HOST_TABLES, 'vcc_conversation_snapshot']);
    expect(current.get(ConversationHost, { strict: false })).toBeInstanceOf(ConversationHost);
    expect(await current.get(ConversationTicketMaintenance, { strict: false }).purge()).toEqual({ conversations: 0, tickets: 0, deliveries: 0, handles: 0, messageRefs: 0, linkCodes: 0, idle: 0, orphanTickets: 0, unindexed: 0, unregisteredRecipients: 0 });
    const kitStore = (current.get(ConversationHost, { strict: false }) as unknown as { ports: { tickets: unknown } }).ports?.tickets;
    if (kitStore !== undefined) expect(kitStore).toBeInstanceOf(AppTicketStore);
    expect(TypeOrmTicketStore).toBeDefined();
  });

  it('exposes the registry, the erasure and the retention of the index; the routes family is off by default (no proofs service, no controller)', async () => {
    current = await boot({ directory: Directory, ports: { log: AppLog } }, CONVERSATION_ENTITIES);
    const get = <T>(token: unknown): T => current!.get<T>(token as never, { strict: false });
    for (const service of [ConversationRegistry, ConversationErasure, ConversationIndexRetention]) expect(get(service)).toBeInstanceOf(service);
    expect(() => get(ConversationAnswerProofs)).toThrow();
  });

  it('CX0: the server API and the module\'s gate handlers are wired; the kit gets the module\'s handlers when the app has none, the app\'s own otherwise', async () => {
    current = await boot({ directory: Directory, ports: { log: AppLog } }, CONVERSATION_ENTITIES);
    const get = <T>(token: unknown): T => current!.get<T>(token as never, { strict: false });
    expect(get(ConversationApi)).toBeInstanceOf(ConversationApi);
    const kit = get<{ handlers?: Record<string, unknown> }>(CONVERSATION_KIT_OPTIONS).handlers ?? {};
    expect(Object.keys(kit).sort()).toEqual(['applyAnswer', 'checkAnswer', 'dispatchOutcome', 'notifyTicket']);
    expect(await (kit.checkAnswer as (...args: unknown[]) => Promise<unknown>)('q', 'u', { actionId: 'a', via: 'inapp', answeredBy: 'u:1', at: 1 }, { conversationId: 'q:app:none' })).toEqual({ type: 'refuse', code: 'NO_HANDLER' });
    await current.close();
    current = await boot({ directory: Directory, ports: { log: AppLog }, handlers: AppHandlers }, CONVERSATION_ENTITIES);
    const own = current.get<{ handlers?: Record<string, unknown> }>(CONVERSATION_KIT_OPTIONS as never, { strict: false }).handlers ?? {};
    expect(Object.keys(own)).toEqual(['checkAnswer']);
    expect(current.get(ConversationApiHandlers, { strict: false })).toBeInstanceOf(ConversationApiHandlers);
  });

  it('with routes.tickets: the proofs service, the ticket service and the human-session rule exist; the kit gets the module\'s consumeProof when the app has none, and keeps the app\'s own', async () => {
    current = await boot({ directory: Directory, ports: { log: AppLog }, routes: { tickets: true } }, CONVERSATION_ENTITIES);
    const get = <T>(token: unknown): T => current!.get<T>(token as never, { strict: false });
    expect(get(ConversationTicketService)).toBeInstanceOf(ConversationTicketService);
    expect(get(CONVERSATION_HUMAN_SESSION)).toBeInstanceOf(StandardHumanSession);
    const proofs = get<ConversationAnswerProofs>(ConversationAnswerProofs);
    const consume = jest.spyOn(proofs, 'consume').mockResolvedValue(true);
    const handlers = get<KitOptionsLike>(CONVERSATION_KIT_OPTIONS).handlers;
    expect(await handlers?.consumeProof?.({ ticketId: 't', updateRef: 'u', participantId: 'p', until: 1 }, { conversationId: 'c' })).toBe(true);
    expect(consume).toHaveBeenCalledTimes(1);
    await current.close();
    @Injectable()
    class OwnHandlers {
      static calls = 0;
      async consumeProof(): Promise<boolean> { OwnHandlers.calls += 1; return false; }
    }
    current = await boot({ directory: Directory, ports: { log: AppLog }, routes: { tickets: true }, handlers: OwnHandlers }, CONVERSATION_ENTITIES);
    const ownProofs = current.get<ConversationAnswerProofs>(ConversationAnswerProofs, { strict: false });
    const ownConsume = jest.spyOn(ownProofs, 'consume');
    const own = current.get<KitOptionsLike>(CONVERSATION_KIT_OPTIONS as never, { strict: false }).handlers;
    expect(await own?.consumeProof?.({ ticketId: 't', updateRef: 'u', participantId: 'p', until: 1 }, { conversationId: 'c' })).toBe(false);
    expect([OwnHandlers.calls, ownConsume.mock.calls.length]).toEqual([1, 0]);
  });

  it('a custom human-session rule is the provider of the port, and the routes family cannot be combined with an app ticket store', () => {
    @Injectable()
    class Rule { userIdOf(): number | null { return 1; } }
    const dynamic = ConversationModule.forRoot({ directory: Directory, routes: { tickets: { humanSession: Rule } } });
    const provided = (dynamic.providers ?? []) as Array<{ provide?: unknown; useExisting?: unknown }>;
    expect(provided.some((provider) => provider.provide === CONVERSATION_HUMAN_SESSION && provider.useExisting === Rule)).toBe(true);
    expect(dynamic.controllers).toHaveLength(1);
    expect(ConversationModule.forRoot({ directory: Directory }).controllers).toEqual([]);
    expect(() => ConversationModule.forRoot({ directory: Directory, routes: { tickets: true }, ticketStore: AppTicketStore })).toThrow(/ticketStore/);
  });

  it('the Telegram services are wired in the module (the link service, the fleet, the channel registry), and the daily maintenance calls the link tables\' retention', async () => {
    current = await boot({ directory: Directory, ports: { log: AppLog } }, CONVERSATION_ENTITIES);
    const get = <T>(token: unknown): T => current!.get<T>(token as never, { strict: false });
    for (const service of [ConversationLinkService, TelegramFleet, ChannelProviders, ConversationLinkMaintenance]) expect(get(service)).toBeInstanceOf(service);
    const purgeLinks = jest.spyOn(get<ConversationLinkMaintenance>(ConversationLinkMaintenance), 'purge');
    await get<ConversationTicketMaintenance>(ConversationTicketMaintenance).purge();
    expect(purgeLinks).toHaveBeenCalledTimes(1);
  });

  it('routes.channels: its controller, and ONE human-session rule shared with routes.tickets (two different classes are a configuration error)', () => {
    @Injectable()
    class Rule { userIdOf(): number | null { return 1; } }
    @Injectable()
    class Other { userIdOf(): number | null { return 2; } }
    const sessionProviders = (dynamic: ReturnType<typeof ConversationModule.forRoot>) => ((dynamic.providers ?? []) as Array<{ provide?: unknown; useExisting?: unknown }>).filter((provider) => provider.provide === CONVERSATION_HUMAN_SESSION);
    const channels = ConversationModule.forRoot({ directory: Directory, routes: { channels: { humanSession: Rule } } });
    expect(channels.controllers).toEqual([ConversationChannelsController]);
    expect(sessionProviders(channels)).toEqual([{ provide: CONVERSATION_HUMAN_SESSION, useExisting: Rule }]);
    expect(sessionProviders(ConversationModule.forRoot({ directory: Directory, routes: { channels: true } }))).toEqual([{ provide: CONVERSATION_HUMAN_SESSION, useExisting: StandardHumanSession }]);
    const both = ConversationModule.forRoot({ directory: Directory, routes: { tickets: { humanSession: Rule }, channels: { humanSession: Rule } } });
    expect(both.controllers).toHaveLength(2);
    expect(sessionProviders(both)).toHaveLength(1);
    expect(sessionProviders(ConversationModule.forRoot({ directory: Directory, routes: { tickets: true, channels: { humanSession: Rule } } }))).toEqual([{ provide: CONVERSATION_HUMAN_SESSION, useExisting: Rule }]);
    expect(sessionProviders(ConversationModule.forRoot({ directory: Directory }))).toEqual([]);
    expect(() => ConversationModule.forRoot({ directory: Directory, routes: { tickets: { humanSession: Rule }, channels: { humanSession: Other } } })).toThrow(/different human-session classes/);
  });

  it('routes.notify with notify options boots on its own: the notifier, the box, its controller and the human-session rule are wired (no tickets, no channels)', async () => {
    current = await boot({ directory: Directory, ports: { log: AppLog }, routes: { notify: true }, notify: { appName: 'Test app', noticeRetentionDays: 30 } }, CONVERSATION_ENTITIES);
    const get = <T>(token: unknown): T => current!.get<T>(token as never, { strict: false });
    for (const service of [ConversationNotifier, ConversationNoticeInbox, ConversationNotifyPrefs, ConversationWebPush, NotifyConnectors, ConversationNotifyMaintenance, ConversationNotifyController]) expect(get(service)).toBeInstanceOf(service);
    expect(get(CONVERSATION_HUMAN_SESSION)).toBeInstanceOf(StandardHumanSession);
    expect(() => get(ConversationTicketService)).toThrow();
    // A notice reaches the box of an active recipient through the module's own database and tables.
    const [result] = await get<ConversationNotifier>(ConversationNotifier).notify({ noticeType: 'test.notice', source: 'spec', category: 'info', title: { raw: 'Hello' } }, [7]);
    expect(result).toMatchObject({ userId: 7, inbox: 'stored' });
    expect((await get<ConversationNoticeInbox>(ConversationNoticeInbox).list(7)).notices).toHaveLength(1);
    // No channel is configured: no external connector exists, the box alone works.
    expect(get<NotifyConnectors>(NotifyConnectors).kinds).toEqual([]);
  });

  it('routes.notify: its controller, and ONE human-session rule shared with the other families (tickets, channels, notify): different classes are a configuration error, one named class serves all', () => {
    @Injectable()
    class Rule { userIdOf(): number | null { return 1; } }
    @Injectable()
    class Other { userIdOf(): number | null { return 2; } }
    const sessionProviders = (dynamic: ReturnType<typeof ConversationModule.forRoot>) => ((dynamic.providers ?? []) as Array<{ provide?: unknown; useExisting?: unknown }>).filter((provider) => provider.provide === CONVERSATION_HUMAN_SESSION);
    const alone = ConversationModule.forRoot({ directory: Directory, routes: { notify: true } });
    expect(alone.controllers).toEqual([ConversationNotifyController]);
    expect(sessionProviders(alone)).toEqual([{ provide: CONVERSATION_HUMAN_SESSION, useExisting: StandardHumanSession }]);
    expect(sessionProviders(ConversationModule.forRoot({ directory: Directory, routes: { notify: { humanSession: Rule } } }))).toEqual([{ provide: CONVERSATION_HUMAN_SESSION, useExisting: Rule }]);
    const all = ConversationModule.forRoot({ directory: Directory, routes: { tickets: { humanSession: Rule }, channels: true, notify: { humanSession: Rule } } });
    expect(all.controllers).toHaveLength(3);
    expect(sessionProviders(all)).toEqual([{ provide: CONVERSATION_HUMAN_SESSION, useExisting: Rule }]);
    expect(ConversationModule.forRoot({ directory: Directory, notify: { appName: 'x' } }).controllers).toEqual([]);
    expect(() => ConversationModule.forRoot({ directory: Directory, routes: { channels: { humanSession: Rule }, notify: { humanSession: Other } } })).toThrow(/different human-session classes/);
    expect(() => ConversationModule.forRoot({ directory: Directory, routes: { tickets: { humanSession: Rule }, notify: { humanSession: Other } } })).toThrow(/different human-session classes/);
  });

  it('a DataSource without the module\'s tables fails loudly at the first use (the tables come with the link: nothing creates them behind its back)', async () => {
    current = await boot({ directory: Directory, ports: { log: AppLog } }, []);
    await expect(current.get(ConversationTicketMaintenance, { strict: false }).purge()).rejects.toThrow(/No metadata|not found|EntityMetadataNotFound/i);
  });
});

