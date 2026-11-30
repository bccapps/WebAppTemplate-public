/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Public surface of the module: what an app (or another module) may import.

export { InteractionModule, interactionControllers, interactionProviders, INTERACTION_EXPORTS } from './InteractionModule';
export type { InteractionCoreOptions, InteractionModuleOptions, InteractionRuntimeOptions } from './interactionOptions';
export type { InteractionPluginOptions } from './plugin';
export { INTERACTION_ENTITIES } from './interactionEntities';
// The conversation core (opt-in `core` option). `INTERACTION_CORE_ENTITIES` is NOT exported here: importing it loads the vendored kit
// (`conversation/interactionCoreEntities.ts`). Only the loader, which requires the vendored files when called, is.
export { ConversationCoreLoadError, loadConversationCore, resolveConversationCoreDir } from './conversation/loadConversationCore';
export type { ConversationCoreFacade, ConversationCoreLoadCode, ConversationCoreVersions, LoadedConversationCore } from './conversation/loadConversationCore';
export { interactionConfigSchema, INTERACTION_MODULE_ID } from './interactionConfigSchema';
export * from './types/interactionTypes';
export * from './types/providerTypes';
export * from './types/ports';
export { InteractionError, INTERACTION_ERRORS, isInteractionError, type InteractionErrorCode } from './errors/InteractionError';
export { InteractionHttpException, InteractionErrorInterceptor } from './errors/InteractionHttpException';
export { UserInteractionService, type ProviderAnswerInput } from './services/UserInteractionService';
export { InteractionHooks } from './services/InteractionRuntime';
export { InteractionTicketCardStore } from './services/InteractionTicketCardStore';
export { TelegramInboundRegistry, type TelegramInboundContext, type TelegramCallbackHandler, type TelegramMessageHandler } from './providers/telegram/TelegramInboundRegistry';
export { CryptInteractionSecretStore } from './adapters/CryptInteractionSecretStore';
export { EventStreamRealtime, INTERACTION_INBOX_TOPIC } from './adapters/EventStreamRealtime';
export { maskKnownSecrets, SECRET_MASK } from './utils/maskKnownSecrets';
export { assertReachable, guardedRequest, isBlockedAddress, validateTargetUrl, NetGuardError, type AddressGuard } from './utils/netGuard';
export { DEFAULT_PUSH_HOSTS, isAllowedPushEndpoint } from './pure/pushHosts';
