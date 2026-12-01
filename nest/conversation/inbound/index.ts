/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The generic inbound channels (lots C9.1 e-mail inbound, C9.2 Slack, C9.3 Discord, C9.4 Matrix — polled): the app's API.
export { ConversationChannelDeliveries, PEER_UNVERIFIED, TEXT_LIMITS, plainTextPlan } from './ConversationChannelDeliveries';
export type { ChannelSendResult, ChannelTextSend, DeliveringChannel, TextLimits } from './ConversationChannelDeliveries';
export { ConversationInboundController, INBOUND_WEBHOOK_PATH, inboundControllerOf } from './ConversationInboundController';
export { DiscordChannelProvider, EmailChannelProvider, MatrixChannelProvider, SlackChannelProvider } from './InboundChannelProviders';
export { DISCORD_PRESS_RULE, EMAIL_PRESS_RULE, INBOUND_CHANNELS, INBOUND_ROUTES, MATRIX_PRESS_RULE, SLACK_PRESS_RULE, isInboundChannel, isInstanceOf, isLinkCode, linkCodeOf } from './inboundConstants';
export type { InboundChannel } from './inboundConstants';
export { InboundInstances } from './InboundInstances';
export type { InboundInstance, InboundInstanceStatus, MatrixPollConnector } from './InboundInstances';
export { matrixServersOf } from './InboundInstances';
export { MatrixFleet } from './MatrixFleet';
export type { MatrixTickOutcome } from './MatrixFleet';
export { MATRIX_DEFAULT_LANG, MATRIX_NOTICE_KEYS, MATRIX_NOTICE_LANGS, matrixLangOf, matrixNoticesOf } from './matrixNotices';
export { CONVERSATION_DISCORD_HTTP, CONVERSATION_INBOUND_OPTIONS, CONVERSATION_INBOUND_SOURCE, CONVERSATION_SLACK_HTTP, INBOUND_DEFAULTS, inboundPerMinuteOf, resolveInboundOptions } from './inboundOptions';
export type { ConversationInboundOptions, DiscordInstanceSpec, EmailInstanceSpec, InboundInstanceSource, InboundInstanceSpec, InboundRuntimeOptions, InboundSecretRef, MatrixInstanceSpec, SlackInstanceSpec } from './inboundOptions';
export { CONVERSATION_INBOUND_EXPORTS, InboundRegistration, conversationInboundControllers, conversationInboundProviders } from './inboundProviders';
export { InboundLinkCodeHandler, InboundUpdateRouter } from './InboundUpdateRouter';
export type { InboundIdentity, InboundMessage, InboundPress, InboundUpdateContext, InboundUpdateHandler, InboundVerdict } from './InboundUpdateRouter';
export { BUSY, InboundWebhooks, REFUSED } from './InboundWebhooks';
export type { InboundAnswer, InboundCall } from './InboundWebhooks';
export { SLACK_API_HOST, SLACK_SPACING_MS, slackHttpClient } from './slackHttpClient';
export type { SlackHttpOptions } from './slackHttpClient';
export { DISCORD_API_HOST, DISCORD_SPACING_MS, channelHttpClient, discordHttpClient } from './channelHttpClient';
export type { ChannelHttpDefaults, ChannelHttpOptions } from './channelHttpClient';
export { DISCORD_DEFAULT_LANG, DISCORD_NOTICE_KEYS, DISCORD_NOTICE_LANGS, discordAnswerOf, discordNoticesOf, noticesFor } from './discordAnswers';
export type { DiscordNotices, NoticeTranslator } from './discordAnswers';
