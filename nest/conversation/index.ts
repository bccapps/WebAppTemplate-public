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
export type { ConversationModuleOptions, ConversationRuntimeOptions } from './conversationOptions';
export * from './ports';
export { ConversationConfig } from './ConversationConfig';
export { CONVERSATION_ENTITIES, CONVERSATION_ENTITIES_WITHOUT_TICKETS, CONVERSATION_HOST_ENTITIES } from './conversationEntities';
export { ConversationConnectors } from './host/ConversationConnectors';
export { ConversationCardResolver } from './host/ConversationCardResolver';
export { ConversationDeliveryHost, DeliveryInFlightError } from './host/ConversationDeliveryHost';
export { ConversationKeyService } from './host/ConversationKeyService';
export { ConversationSecrets } from './host/ConversationSecrets';
export { ConversationTicketMaintenance } from './host/ConversationTicketMaintenance';
export type { PurgeCounts, PurgeLimits } from './host/ConversationTicketMaintenance';
export { ConversationCoreLoadError, loadConversationCore } from './host/loadConversationCore';
export type { LoadedCore } from './host/loadConversationCore';
export { PressBindings } from './host/pressBindings';
export type { PressBindingRule } from './host/pressBindings';
export { ConversationHost, ConversationStore, TickScheduler } from './core/kits/nest';
