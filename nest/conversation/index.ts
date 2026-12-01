/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

export { ConversationModule } from './ConversationModule';
export { plugin } from './plugin';
export type { ConversationPluginOptions } from './plugin';
export type { ConversationChannelRoutesOptions, ConversationModuleOptions, ConversationRuntimeOptions } from './conversationOptions';
export * from './ports';
export { ConversationConfig } from './ConversationConfig';
export { CONVERSATION_ENTITIES, CONVERSATION_ENTITIES_WITHOUT_TICKETS, CONVERSATION_HOST_ENTITIES } from './conversationEntities';
export { ConvConversationAccountEntity } from './entities/ConvConversationAccountEntity';
export { ConvConversationEntity } from './entities/ConvConversationEntity';
export { ConversationConnectors } from './host/ConversationConnectors';
export { ConversationCardResolver } from './host/ConversationCardResolver';
export { ConversationDeliveryHost, DeliveryInFlightError } from './host/ConversationDeliveryHost';
export { ConversationKeyService } from './host/ConversationKeyService';
export { ConversationSecrets } from './host/ConversationSecrets';
export { ConversationTicketMaintenance } from './host/ConversationTicketMaintenance';
export type { ForgetCounts } from './host/ConversationTicketMaintenance';
export { ConversationUserChannelError, ConversationUserChannels, USER_CHANNEL_PATTERN } from './host/ConversationUserChannels';
export type { ConversationUserChannelErrorCode, UserChannelImport, UserChannelImportCounts, UserChannelState } from './host/ConversationUserChannels';
export { ConvUserChannelEntity } from './entities/ConvUserChannelEntity';
export { ConversationErasure } from './host/ConversationErasure';
export type { ErasureCounts, ErasureLimits } from './host/ConversationErasure';
export { ConversationAlarms } from './host/ConversationAlarms';
export type { ConversationAlarmCounts } from './host/ConversationAlarms';
export { ConversationIndexRetention } from './host/ConversationIndexRetention';
export { CONVERSATION_ACCOUNTS_MAX, CONVERSATION_ID_MAX, ConversationRegistry, ConversationRegistryError } from './host/ConversationRegistry';
export type { AskEvent, ConversationRegistryErrorCode, RegisterConversation } from './host/ConversationRegistry';
export { ConversationAnswerProofs } from './tickets/ConversationAnswerProofs';
export { ConversationTicketError } from './tickets/ConversationTicketError';
export type { ConversationTicketErrorCode } from './tickets/ConversationTicketError';
export { ConversationTicketService } from './tickets/ConversationTicketService';
export { encodeTicketHandle, parseTicketHandle } from './tickets/ticketHandle';
export type { TicketRef } from './tickets/ticketHandle';
export type { ConversationTicketDto } from './tickets/ticketDto';
export {
  CONVERSATION_FRESH_PROOF_METHODS,
  CONVERSATION_HUMAN_SESSION,
  DEFAULT_PARTICIPANT_RULE,
  StandardHumanSession,
  conversationParticipantId,
  conversationUserOfParticipant,
  standardHumanSessionUserId,
} from './tickets/ticketPorts';
export type { ConversationHumanSession, ConversationParticipantRule, ConversationRequest, ConversationTicketRoutesOptions, ResolvedTicketRoutes } from './tickets/ticketPorts';
export type { PurgeCounts, PurgeLimits } from './host/ConversationTicketMaintenance';
export { ConversationCoreLoadError, loadConversationCore } from './host/loadConversationCore';
export type { LoadedCore } from './host/loadConversationCore';
export { PressBindings } from './host/pressBindings';
export type { PressBindingRule } from './host/pressBindings';
export { ConversationHost, ConversationStore, TickScheduler } from './core/kits/nest';
// The connectors an app drives itself (an app channel over the module's registry: one Telegram connector per person's bot, CA6), from the
// vendored core: never a deep `core/connectors/*/cjs` import in an app.
export { SecretRef, fetchHttpClient } from './core/connectors/core/cjs';
export type { Connector, HttpClient, HttpRequest, HttpResponse } from './core/connectors/core/cjs';
export { TelegramConnector, botIdOf, isBotToken } from './core/connectors/telegram/cjs';
export { vapidAuthorization } from './core/connectors/webpush/cjs';
export * from './telegram';
export * from './notify';
export * from './inbound';
export * from './api';
export { CONVERSATION_ADMIN_ROUTES, ConversationAdminController, resolveAdminRoutes } from './admin/ConversationAdminController';
export type { ConversationAdminRoutesOptions, ResolvedAdminRoutes } from './admin/ConversationAdminController';
export { ConversationAdminInterceptor, isAdminRequest } from './admin/ConversationAdminInterceptor';
export type { ConversationChannelAdminDto } from './admin/ConversationChannelAdminDto';
