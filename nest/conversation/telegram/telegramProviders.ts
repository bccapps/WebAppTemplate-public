/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Injectable, type OnModuleInit, type Provider, type Type } from '@nestjs/common';
import { fetchHttpClient } from '../core/connectors/core/cjs';
import { ChannelProviders } from '../channels/ChannelProviders';
import { TelegramChannelProvider } from '../channels/TelegramChannelProvider';
import { PressBindings } from '../host/pressBindings';
import { ConversationLinkErasure } from '../links/ConversationLinkErasure';
import { ConversationLinkMaintenance } from '../links/ConversationLinkMaintenance';
import { ConversationLinkListeners } from '../links/linkListeners';
import { ConversationLinkService } from '../links/ConversationLinkService';
import { ConversationMessageRefs } from '../links/ConversationMessageRefs';
import { ConversationTelegramTargets } from '../links/ConversationTelegramTargets';
import { CoreLinkRules } from '../links/CoreLinkRules';
import { ConnectorStateStore } from './ConnectorStateStore';
import { ConversationTelegramMigration } from './ConversationTelegramMigration';
import { spacedHttpClient } from './spacedHttpClient';
import { TELEGRAM_CHANNEL, TELEGRAM_PRESS_RULE } from './telegramConstants';
import {
  CONVERSATION_TELEGRAM_BOT_SOURCE,
  CONVERSATION_TELEGRAM_FILES,
  CONVERSATION_TELEGRAM_HTTP,
  CONVERSATION_TELEGRAM_OPTIONS,
  resolveTelegramOptions,
  type ConversationTelegramOptions,
} from './telegramOptions';
import { TelegramFleet } from './TelegramFleet';
import { TelegramLinkStartHandler } from './TelegramLinkStartHandler';
import { TelegramUpdateRouter } from './TelegramUpdateRouter';

/** Registers the press rule of Telegram (`PressBindings`) and the channel's entry of `GET /me/channels` when the module starts. */
@Injectable()
export class TelegramRegistration implements OnModuleInit {
  constructor(
    private readonly bindings: PressBindings,
    private readonly channels: ChannelProviders,
    private readonly telegram: TelegramChannelProvider,
  ) {}

  onModuleInit(): void {
    this.bindings.register(TELEGRAM_CHANNEL, TELEGRAM_PRESS_RULE);
    this.channels.register(this.telegram);
  }
}

function optionalPort<T>(token: symbol, impl: Type<T> | undefined): Provider[] {
  return impl === undefined ? [{ provide: token, useValue: null }] : [impl, { provide: token, useExisting: impl }];
}

/**
 * Every provider of the Telegram lot, to spread into `ConversationModule.forRoot`'s `providers`: the tables' services, the link service, the fleet, the
 * update router, the address book, the account erasure and the registrations. Needs from the module: `ConversationConnectors`, `ConversationSecrets`,
 * `ConversationKeyService`, `ConversationCardResolver`, `PressBindings`, `CONVERSATION_CORE`, `CONVERSATION_LOG`, `CONVERSATION_OPTIONS`, `CONVERSATION_DIRECTORY`
 * and `InstanceRoleService` (common). The entities (`CONVERSATION_TELEGRAM_ENTITIES`) go to `TypeOrmModule.forFeature`.
 */
export function conversationTelegramProviders(options: ConversationTelegramOptions = {}): Provider[] {
  return [
    { provide: CONVERSATION_TELEGRAM_OPTIONS, useValue: resolveTelegramOptions(options) },
    ...optionalPort(CONVERSATION_TELEGRAM_BOT_SOURCE, options.bots),
    ...optionalPort(CONVERSATION_TELEGRAM_FILES, options.files),
    options.http === undefined
      ? { provide: CONVERSATION_TELEGRAM_HTTP, useFactory: () => spacedHttpClient(fetchHttpClient()) }
      : { provide: CONVERSATION_TELEGRAM_HTTP, useClass: options.http },
    ConnectorStateStore,
    CoreLinkRules,
    ConversationLinkListeners,
    ConversationLinkService,
    ConversationMessageRefs,
    ConversationTelegramTargets,
    ConversationTelegramMigration,
    ConversationLinkErasure,
    ConversationLinkMaintenance,
    TelegramLinkStartHandler,
    TelegramUpdateRouter,
    TelegramFleet,
    ChannelProviders,
    TelegramChannelProvider,
    TelegramRegistration,
  ];
}

/** What the module exports for the app's code (its handlers, resolver and screens): inject these, never import the module. */
export const CONVERSATION_TELEGRAM_EXPORTS = [
  TelegramFleet,
  TelegramUpdateRouter,
  ConversationLinkService,
  ConversationLinkListeners,
  ConversationMessageRefs,
  ConversationLinkMaintenance,
  ConversationTelegramTargets,
  ConversationTelegramMigration,
  ConnectorStateStore,
  ChannelProviders,
];
