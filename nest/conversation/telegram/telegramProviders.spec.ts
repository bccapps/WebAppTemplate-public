/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The provider list of the lot assembled by Nest: every service resolves from what the module offers, the registrations happen at start-up, the bot source
// is read, and the fleet stops with the application. The module's own services are replaced by the rig's (their wiring is `ConversationModule`'s, not this lot's).
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { Injectable } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { InstanceRoleService } from '../../common/services/InstanceRoleService';
import { ChannelProviders } from '../channels/ChannelProviders';
import { ConversationCardResolver } from '../host/ConversationCardResolver';
import { ConversationConnectors } from '../host/ConversationConnectors';
import { ConversationKeyService } from '../host/ConversationKeyService';
import { ConversationSecrets } from '../host/ConversationSecrets';
import { PressBindings } from '../host/pressBindings';
import { ConversationLinkErasure } from '../links/ConversationLinkErasure';
import { ConversationLinkService } from '../links/ConversationLinkService';
import { ConversationTelegramTargets } from '../links/ConversationTelegramTargets';
import { CONVERSATION_CORE, CONVERSATION_LOG, CONVERSATION_OPTIONS } from '../ports';
import { buildTelegramRig, openTelegramDatabase, realCore, seedBot, TELEGRAM_TEST_ENTITIES, type TelegramRig } from '../testing/telegramRig.testkit';
import type { OpenDatabase } from '../testing/conversationHarness';
import { hasSqliteDriver } from '../testing/sqliteDriver';
import { TelegramFleet } from './TelegramFleet';
import { CONVERSATION_TELEGRAM_EXPORTS, conversationTelegramProviders } from './telegramProviders';
import { CONVERSATION_TELEGRAM_BOT_SOURCE, CONVERSATION_TELEGRAM_HTTP, type TelegramBotSource, type TelegramBotSpec } from './telegramOptions';
import { TELEGRAM_CHANNEL } from './telegramConstants';

const OP = '424242';

(hasSqliteDriver ? describe : describe.skip)('conversationTelegramProviders', () => {
  let db: OpenDatabase;
  let rig: TelegramRig;
  let module: TestingModule | null = null;

  beforeEach(async () => {
    db = await openTelegramDatabase({ type: 'sqlite' });
    rig = await buildTelegramRig(db);
  });
  afterEach(async () => {
    await module?.close();
    module = null;
    await db.close();
  });

  async function boot(background: boolean, options: Parameters<typeof conversationTelegramProviders>[0] = {}, worker = true): Promise<TestingModule> {
    const repositories = TELEGRAM_TEST_ENTITIES.map((entity) => ({ provide: getRepositoryToken(entity), useValue: db.dataSource.getRepository(entity) }));
    module = await Test.createTestingModule({
      providers: [
        ...conversationTelegramProviders(options),
        ...repositories,
        { provide: ConversationConnectors, useValue: rig.connectors },
        { provide: ConversationSecrets, useValue: new ConversationSecrets(rig.secrets, rig.log) },
        { provide: ConversationKeyService, useValue: rig.keys },
        { provide: ConversationCardResolver, useValue: rig.cards },
        { provide: PressBindings, useValue: new PressBindings() },
        { provide: CONVERSATION_CORE, useValue: await realCore() },
        { provide: CONVERSATION_LOG, useValue: rig.log },
        { provide: CONVERSATION_OPTIONS, useValue: { background } },
        { provide: InstanceRoleService, useValue: { isWorker: () => worker } },
      ],
    }).compile();
    await module.init();
    return module;
  }

  it('resolves every provider and exports the services an app injects', async () => {
    const built = await boot(false);
    for (const exported of CONVERSATION_TELEGRAM_EXPORTS) expect(built.get(exported)).toBeDefined();
    expect(built.get(ConversationLinkService)).toBeDefined();
    expect(built.get(ConversationTelegramTargets)).toBeDefined();
    expect(built.get(ConversationLinkErasure).erasureKey).toBe('conversation.links');
    expect(built.get(CONVERSATION_TELEGRAM_HTTP)).toHaveProperty('request');
  });

  it('registers the Telegram press rule and the channel entry at start-up', async () => {
    const built = await boot(false);
    expect(built.get(PressBindings).ruleOf(TELEGRAM_CHANNEL)).toMatchObject({ accountFact: 'from', chatFact: 'chat', messageFact: 'message' });
    expect(built.get(ChannelProviders).channels()).toEqual([TELEGRAM_CHANNEL]);
  });

  it('reads the app\'s bot list on its own at start-up (registered even with `background: false`, polling only in the background on a worker) and through `syncFromSource`', async () => {
    @Injectable()
    class Source implements TelegramBotSource {
      static specs: TelegramBotSpec[] = [];
      async list(): Promise<TelegramBotSpec[]> {
        return Source.specs;
      }
    }
    Source.specs = [seedBot(rig, OP, null)];
    const quiet = await boot(false, { bots: Source });
    expect(quiet.get(CONVERSATION_TELEGRAM_BOT_SOURCE)).toBeInstanceOf(Source);
    // `background: false` gates the poll loops only: the app's bots are registered all the same (a reply may leave from any process).
    for (let waited = 0; waited < 3000 && quiet.get(TelegramFleet).status().length === 0; waited += 25) await new Promise((resolve) => setTimeout(resolve, 25));
    expect(quiet.get(TelegramFleet).status()).toMatchObject([{ instance: OP, running: false }]);
    expect(rig.api.callsOf(OP, 'getUpdates')).toHaveLength(0);
    await quiet.get(TelegramFleet).syncFromSource();
    expect(quiet.get(TelegramFleet).status().map((bot) => bot.instance)).toEqual([OP]);
    await quiet.get(TelegramFleet).remove(OP);
    await quiet.close();
    module = null;

    const live = await boot(true, { bots: Source });
    const fleet = live.get(TelegramFleet);
    for (let waited = 0; waited < 3000 && fleet.status().length === 0; waited += 25) await new Promise((resolve) => setTimeout(resolve, 25));
    expect(fleet.status()).toMatchObject([{ instance: OP, running: true }]);
  });

  it('a source that throws changes nothing and is traced by a code', async () => {
    @Injectable()
    class Broken implements TelegramBotSource {
      async list(): Promise<TelegramBotSpec[]> {
        throw new Error(`cannot read ${rig.secrets}`);
      }
    }
    const built = await boot(false, { bots: Broken });
    await built.get(TelegramFleet).add(seedBot(rig, OP, null));
    await built.get(TelegramFleet).syncFromSource();
    expect(built.get(TelegramFleet).status()).toHaveLength(1);
    // The boot-time sync (always run, F10) may already have traced a SOURCE_FAILED before the add, depending on timing.
    const codes = rig.log.of('conversation.telegram.bot').map((trace) => trace.fields.code);
    expect(codes.slice(-2)).toEqual(['ADDED', 'SOURCE_FAILED']);
    expect(codes.filter((code) => code !== 'SOURCE_FAILED')).toEqual(['ADDED']);
  });

  it('an API process (not a worker) registers the bots but never polls; shutdown frees the leases', async () => {
    const api = await boot(true, {}, false);
    await api.get(TelegramFleet).add(seedBot(rig, OP, null));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(api.get(TelegramFleet).status()).toMatchObject([{ instance: OP, running: false }]);
    expect(rig.api.callsOf(OP, 'getUpdates')).toHaveLength(0);
    await api.get(TelegramFleet).tick(OP);
    expect(await rig.states.stateOf('telegram', OP)).toMatchObject({ leaseOwner: api.get(TelegramFleet).leaseOwnerOf(OP) });
    await api.close();
    module = null;
    expect(await rig.states.stateOf('telegram', OP)).toMatchObject({ leaseOwner: null });
  });
});
