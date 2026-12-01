/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The lot plugged into the REAL `ConversationModule` (its global exports are everything the lot needs), on SQLite with the real core: a link by code, a
// delivery through the module's registry and delivery host, the signed button coming back, the account erasure. The only fakes are the Bot API and
// `common`. In the module itself the same providers are spread into `ConversationModule.forRoot`'s own provider list (see README, « Fusion »).
import { afterEach, describe, expect, it } from '@jest/globals';
import { Inject, Injectable, Module } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { getDataSourceToken, TypeOrmModule } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { CommonModule } from '../../common/CommonModule';
import { CronLockService } from '../../common/services/CronLockService';
import { HealthContributorRegistry } from '../../common/services/HealthContributorRegistry';
import { InstanceRoleService } from '../../common/services/InstanceRoleService';
import { ModuleConfigService } from '../../common/services/ModuleConfigService';
import type { DeliverRequest } from '../core/kits/nest';
import { ConversationChannelsController } from '../channels/ConversationChannelsController';
import { CONVERSATION_ENTITIES } from '../conversationEntities';
import { ConversationModule } from '../ConversationModule';
import { ConversationConnectors } from '../host/ConversationConnectors';
import { ConversationLinkErasure } from '../links/ConversationLinkErasure';
import { ConversationLinkService } from '../links/ConversationLinkService';
import { ConversationTelegramTargets } from '../links/ConversationTelegramTargets';
import { CONVERSATION_SECRET_STORE, type ConversationTargetResolver, type ResolvedDelivery } from '../ports';
import { CONVERSATION_HUMAN_SESSION, StandardHumanSession } from '../tickets/ticketPorts';
import { FakeBotApi, FakeSecretStore, pressUpdate, seedBot, textUpdate, TELEGRAM_TEST_ENTITIES, telegramDelivery } from '../testing/telegramRig.testkit';
import { MemoryLog, useTestKeyEnv } from '../testing/conversationHarness';
import { hasSqliteDriver } from '../testing/sqliteDriver';
import { ConvCardHandleEntity } from '../entities/ConvCardHandleEntity';
import { ConvChannelLinkEntity } from '../entities/ConvChannelLinkEntity';
import { CONVERSATION_TELEGRAM_EXPORTS, conversationTelegramProviders } from './telegramProviders';
import { TelegramFleet } from './TelegramFleet';
import { TelegramUpdateRouter } from './TelegramUpdateRouter';
import { CONVERSATION_TELEGRAM_ENTITIES } from './telegramEntities';

const OP = '424242';
const api = new FakeBotApi();
const secrets = new FakeSecretStore();
const log = new MemoryLog();

@Injectable()
class Directory {
  async isActive(): Promise<boolean> { return true; }
  async isAdmin(): Promise<boolean> { return false; }
}

@Injectable()
class AppSecrets {
  async reveal(ref: string, owner: number | null, kind: 'telegram.botToken' | 'webpush.vapid'): Promise<string> { return secrets.reveal(ref, owner, kind); }
}

@Injectable()
class AppLog {
  trace(check: string, outcome: 'ok' | 'violation' | 'info', fields?: Record<string, string | number | boolean>): void { log.trace(check, outcome, fields); }
}

@Injectable()
class AppBotApi {
  request = api.request.bind(api);
}

/** The app's resolver: the link tables as an address book, reached lazily (the module builds the resolver before the lot's providers exist). */
@Injectable()
class AppTargets implements ConversationTargetResolver {
  constructor(@Inject(ModuleRef) private readonly moduleRef: ModuleRef) {}

  async resolve(request: DeliverRequest): Promise<ResolvedDelivery | undefined> {
    const targets = this.moduleRef.get(ConversationTelegramTargets, { strict: false });
    const address = await targets.addressOfParticipant(request.recipient);
    return address === undefined ? undefined : targets.deliveryOf(address, { conversationId: 'q:test:1', cards: { conversationId: 'q:test:1', ticketId: 'ticket-1' }, buttonsExpireAt: Date.now() + 3_600_000 });
  }
}

@Module({ providers: [{ provide: ModuleConfigService, useValue: { register: () => undefined, getResolvedValue: () => undefined } }, { provide: CronLockService, useValue: { runIfDue: async () => true } }, { provide: InstanceRoleService, useValue: { isWorker: () => true } }, HealthContributorRegistry], exports: [ModuleConfigService, CronLockService, InstanceRoleService, HealthContributorRegistry] })
class FakeCommonModule {}

/** The lot as the module will carry it: its providers, controller and tables, beside the real `ConversationModule`. */
@Module({
  imports: [TypeOrmModule.forFeature([...CONVERSATION_TELEGRAM_ENTITIES, ConvCardHandleEntity]), CommonModule],
  providers: [...conversationTelegramProviders({ http: AppBotApi }), { provide: CONVERSATION_HUMAN_SESSION, useClass: StandardHumanSession }],
  controllers: [ConversationChannelsController],
  exports: CONVERSATION_TELEGRAM_EXPORTS,
})
class TelegramLotModule {}

let current: Awaited<ReturnType<typeof boot>> | undefined;
async function boot() {
  useTestKeyEnv();
  const module = await Test.createTestingModule({
    imports: [
      TypeOrmModule.forRoot({ type: 'better-sqlite3', database: ':memory:', entities: [...CONVERSATION_ENTITIES, ...TELEGRAM_TEST_ENTITIES.filter((entity) => !(CONVERSATION_ENTITIES as readonly unknown[]).includes(entity))], synchronize: true }),
      ConversationModule.forRoot({ background: false, directory: Directory, ports: { secretStore: AppSecrets, log: AppLog }, targets: AppTargets }),
      TelegramLotModule,
    ],
  })
    .overrideModule(CommonModule)
    .useModule(FakeCommonModule)
    .compile();
  await module.init();
  return module;
}

afterEach(async () => {
  await current?.close();
  current = undefined;
  log.records.length = 0;
});

(hasSqliteDriver ? describe : describe.skip)('the Telegram lot inside the real ConversationModule', () => {
  it('links a person by code, delivers through the module\'s registry, takes the signed button back, and erases the links with the account', async () => {
    current = await boot();
    const get = <T>(token: unknown): T => current!.get<T>(token as never, { strict: false });
    expect(CONVERSATION_SECRET_STORE).toBeDefined();
    const fleet = get<TelegramFleet>(TelegramFleet);
    const links = get<ConversationLinkService>(ConversationLinkService);
    const seen: string[] = [];
    get<TelegramUpdateRouter>(TelegramUpdateRouter).register({
      handle: async (update, context) => {
        if (update.type === 'press') seen.push(JSON.stringify((await context.resolvePress(update)).ok));
        return true;
      },
    });
    expect(await fleet.add(seedBot({ secrets }, OP, null))).toEqual({ ok: true, instance: OP });
    expect(get<ConversationConnectors>(ConversationConnectors).registry.instances('telegram')).toEqual([OP]);

    const { code } = await links.issueCode(7, 'telegram', OP);
    api.push(OP, textUpdate(10, 1001, `/start ${code}`));
    expect(await fleet.tick(OP)).toMatchObject({ status: 'polled', handled: 1 });
    expect((await links.linksOf(7, 'telegram')).map((link) => link.instance)).toEqual([OP]);

    expect((await get<ConversationConnectors>(ConversationConnectors).registry.deliver(telegramDelivery(7, { buttons: true }))).status).toBe('sent');
    const sent = api.callsOf(OP, 'sendMessage').at(-1)!.payload;
    const data = (sent.reply_markup as { inline_keyboard: Array<Array<{ callback_data: string }>> }).inline_keyboard[0][0].callback_data;
    api.push(OP, pressUpdate(11, 1001, 101, data));
    await fleet.tick(OP);
    expect(seen).toEqual(['true']);

    await get<ConversationLinkErasure>(ConversationLinkErasure).onAccountErased(7);
    expect(await links.linksOf(7, 'telegram')).toHaveLength(0);
    expect(await get<DataSource>(getDataSourceToken()).getRepository(ConvChannelLinkEntity).count()).toBe(0);
    await fleet.stop();
  });
});
