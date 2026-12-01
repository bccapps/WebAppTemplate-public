/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The public surface of the Telegram lot (to be re-exported by `conversation/index.ts`).
export { ChannelProviders, type ConversationChannelProvider } from '../channels/ChannelProviders';
export type { ConversationChannelBotDto, ConversationChannelDto, ConversationChannelLinkDto, ConversationLinkCodeDto } from '../channels/channelDtos';
export { ConversationChannelsController } from '../channels/ConversationChannelsController';
export { TelegramChannelProvider } from '../channels/TelegramChannelProvider';
export { ConversationLinkListeners, type ConversationLinkListener, type LinkAttemptEvent, type LinkRefusedEvent, type LinkRefusalCode, type LinkRemovedEvent } from '../links/linkListeners';
export { ConversationLinkRefusals, type RefusalReport } from '../links/ConversationLinkRefusals';
export { ConversationLinkService, ConversationLinkError, type IssuedCode } from '../links/ConversationLinkService';
export { ConversationLinkMaintenance, type LinkPurgeCounts } from '../links/ConversationLinkMaintenance';
export { ConversationMessageRefs, isOpaqueSubject, type MessageRefHit, type MessageRefInput } from '../links/ConversationMessageRefs';
export { ConversationTelegramTargets, type DeliveryBase, type TelegramAddress } from '../links/ConversationTelegramTargets';
export { participantOfUser, userOfParticipant } from '../links/participants';
export { ConnectorStateStore } from './ConnectorStateStore';
export {
  ConversationTelegramMigration,
  type LegacyMessageRef,
  type LegacyTelegramLink,
  type LegacyTelegramOffset,
  type LinkMigrationResult,
  type MigrationCounts,
} from './ConversationTelegramMigration';
export { spacedHttpClient } from './spacedHttpClient';
export { TELEGRAM_CHANNEL, TELEGRAM_PRESS_RULE } from './telegramConstants';
export { CONVERSATION_TELEGRAM_ENTITIES } from './telegramEntities';
export { TelegramFleet, type AddRefusal, type AddResult, type FleetBotStatus, type TickOutcome } from './TelegramFleet';
export { CONVERSATION_TELEGRAM_EXPORTS, conversationTelegramProviders } from './telegramProviders';
export type { ConversationTelegramOptions, TelegramBotSource, TelegramBotSpec } from './telegramOptions';
export { TelegramUpdateRouter, type TelegramUpdateContext, type TelegramUpdateHandler } from './TelegramUpdateRouter';
