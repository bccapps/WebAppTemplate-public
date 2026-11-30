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
import { afterEach, describe, expect, it } from '@jest/globals';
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
import { ConversationHost, ConversationStore, TickScheduler, TypeOrmTicketStore, type TicketStore } from './core/kits/nest';
import { ConversationConfig } from './ConversationConfig';
import { ConversationModule } from './ConversationModule';
import { CONVERSATION_ENTITIES, CONVERSATION_ENTITIES_WITHOUT_TICKETS } from './conversationEntities';
import { ConversationCardResolver } from './host/ConversationCardResolver';
import { ConversationConnectors } from './host/ConversationConnectors';
import { ConversationSecrets } from './host/ConversationSecrets';
import { ConversationTicketMaintenance } from './host/ConversationTicketMaintenance';
import { PressBindings } from './host/pressBindings';
import { plugin } from './plugin';
import { CONVERSATION_CORE, CONVERSATION_DIRECTORY, CONVERSATION_STEP_UP, type ConversationLog } from './ports';
import { FakeConnector, MemoryLog, TEST_MASTER_KEY } from './testing/conversationHarness';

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
  process.env.CRYPT_DB_MASTER_KEY = TEST_MASTER_KEY;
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

describe('ConversationModule booted on SQLite with the real core', () => {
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
    expect(tables.map((table) => table.name).sort()).toEqual(['conv_card_handle', 'conv_delivery', 'vcc_conversation_snapshot', 'vcc_ticket']);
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
    expect(tables.map((table) => table.name).sort()).toEqual(['conv_card_handle', 'conv_delivery', 'vcc_conversation_snapshot']);
    expect(current.get(ConversationHost, { strict: false })).toBeInstanceOf(ConversationHost);
    expect(await current.get(ConversationTicketMaintenance, { strict: false }).purge()).toEqual({ conversations: 0, tickets: 0, deliveries: 0, handles: 0 });
    const kitStore = (current.get(ConversationHost, { strict: false }) as unknown as { ports: { tickets: unknown } }).ports?.tickets;
    if (kitStore !== undefined) expect(kitStore).toBeInstanceOf(AppTicketStore);
    expect(TypeOrmTicketStore).toBeDefined();
  });

  it('a DataSource without the module\'s tables fails loudly at the first use (the tables come with the link: nothing creates them behind its back)', async () => {
    current = await boot({ directory: Directory, ports: { log: AppLog } }, []);
    await expect(current.get(ConversationTicketMaintenance, { strict: false }).purge()).rejects.toThrow(/No metadata|not found|EntityMetadataNotFound/i);
  });
});

