/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The webhook channels (lots C9.1 e-mail inbound, C9.2 Slack): the app's API.
export { ConversationChannelDeliveries, plainTextPlan } from './ConversationChannelDeliveries';
export type { ChannelSendResult, ChannelTextSend } from './ConversationChannelDeliveries';
export { ConversationInboundController, INBOUND_WEBHOOK_PATH, inboundControllerOf } from './ConversationInboundController';
export { EmailChannelProvider, SlackChannelProvider } from './InboundChannelProviders';
export { EMAIL_PRESS_RULE, INBOUND_CHANNELS, INBOUND_ROUTES, SLACK_PRESS_RULE, isInboundChannel, isLinkCode, linkCodeOf } from './inboundConstants';
export type { InboundChannel } from './inboundConstants';
export { InboundInstances } from './InboundInstances';
export type { InboundInstance, InboundInstanceStatus } from './InboundInstances';
export { CONVERSATION_INBOUND_OPTIONS, CONVERSATION_INBOUND_SOURCE, CONVERSATION_SLACK_HTTP, INBOUND_DEFAULTS, inboundPerMinuteOf, resolveInboundOptions } from './inboundOptions';
export type { ConversationInboundOptions, EmailInstanceSpec, InboundInstanceSource, InboundInstanceSpec, InboundRuntimeOptions, InboundSecretRef, SlackInstanceSpec } from './inboundOptions';
export { CONVERSATION_INBOUND_EXPORTS, InboundRegistration, conversationInboundControllers, conversationInboundProviders } from './inboundProviders';
export { InboundLinkCodeHandler, InboundUpdateRouter } from './InboundUpdateRouter';
export type { InboundIdentity, InboundMessage, InboundPress, InboundUpdateContext, InboundUpdateHandler, InboundVerdict } from './InboundUpdateRouter';
export { BUSY, InboundWebhooks, REFUSED } from './InboundWebhooks';
export type { InboundAnswer, InboundCall } from './InboundWebhooks';
export { SLACK_API_HOST, SLACK_SPACING_MS, slackHttpClient } from './slackHttpClient';
export type { SlackHttpOptions } from './slackHttpClient';
