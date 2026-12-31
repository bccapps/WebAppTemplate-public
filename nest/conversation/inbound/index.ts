/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The generic inbound channels (lots C9.1 e-mail inbound, C9.2 Slack, C9.3 Discord and C9.4 Matrix — polled): the app's API.
export { ConversationChannelDeliveries, PEER_UNVERIFIED, TEXT_LIMITS, cardRowsOf, cardTextPlan, plainTextPlan } from './ConversationChannelDeliveries';
export type { CardChannel, ChannelCardButton, ChannelCardSend, ChannelSeenMark, ChannelSendResult, ChannelTextSend, DeliveringChannel, TextLimits } from './ConversationChannelDeliveries';
export { ConversationInboundController, INBOUND_WEBHOOK_PATH, inboundControllerOf } from './ConversationInboundController';
export { DiscordChannelProvider, EmailChannelProvider, MatrixChannelProvider, SignalChannelProvider, SlackChannelProvider, WhatsAppChannelProvider } from './InboundChannelProviders';
export { DISCORD_PRESS_RULE, EMAIL_PRESS_RULE, HANDSHAKE_CHANNELS, INBOUND_CHANNELS, INBOUND_ROUTES, MATRIX_PRESS_RULE, SLACK_PRESS_RULE, WHATSAPP_PRESS_RULE, acceptsMethod, isInboundChannel, isInstanceOf, isLinkCode, linkCodeOf, signalPressRule } from './inboundConstants';
export type { InboundChannel } from './inboundConstants';
export { InboundInstances, serves } from './InboundInstances';
export type { InboundInstance, InboundInstanceStatus, DiscordPollConnector, MatrixPollConnector, SignalPollConnector } from './InboundInstances';
export { matrixServersOf, signalEndpointOf } from './InboundInstances';
export { MatrixFleet } from './MatrixFleet';
export type { MatrixTickOutcome } from './MatrixFleet';
export { SignalChallenges } from './SignalChallenges';
export type { SignalChallengeHooks, SignalChallengeView } from './SignalChallenges';
export { BAD_ACCOUNT_MODE, BAD_RECEIVE_MODE, signalAccountModeOf, signalLineOptionsOf, signalReceiveModeOf } from './signalHostOptions';
export type { SignalAccountMode, SignalLineRole, SignalReceiveMode } from './signalHostOptions';
export { SIGNAL_POLL_CODES, SIGNAL_QUIET_CODES, SignalFleet, signalPollCodeOf } from './SignalFleet';
export type { SignalFleetStatus, SignalTickOutcome } from './SignalFleet';
export { MATRIX_DEFAULT_LANG, MATRIX_NOTICE_KEYS, MATRIX_NOTICE_LANGS, matrixLangOf, matrixNoticesOf } from './matrixNotices';
export type { NoticeTranslator } from './matrixNotices';
export { DISCORD_POLL_CODES, DISCORD_QUIET_CODES, DiscordFleet } from './DiscordFleet';
export { ConversationReadReceipts } from './ConversationReadReceipts';
export type { ChannelReadEvent, ChannelReadListener } from './ConversationReadReceipts';
export { ConversationSeenMarks } from './ConversationSeenMarks';
export type { SeenMarkInput } from './ConversationSeenMarks';
export { DiscordSalons, isSalonAddress } from './DiscordSalons';
export type { DiscordSalonsHost } from './DiscordSalons';
export type { LineFleetStatus, LineTickOutcome } from './LineFleet';
export { CONVERSATION_DISCORD_HTTP, CONVERSATION_DISCORD_SOCKET, CONVERSATION_INBOUND_FILES, CONVERSATION_INBOUND_OPTIONS, CONVERSATION_INBOUND_SOURCE, CONVERSATION_SIGNAL_HOST, CONVERSATION_SIGNAL_TRANSPORT, CONVERSATION_SLACK_HTTP, CONVERSATION_WHATSAPP_HTTP, INBOUND_DEFAULTS, WHATSAPP_API_VERSION, inboundPerMinuteOf, resolveInboundOptions } from './inboundOptions';
export type { ConversationInboundOptions, DiscordInstanceSpec, DiscordSocketFactory, EmailInstanceSpec, InboundInstanceSource, InboundInstanceSpec, InboundRuntimeOptions, InboundSecretRef, MatrixInstanceSpec, SignalHostConfig, SignalHostSource, SignalInstanceSpec, SignalTransportFactory, SlackInstanceSpec, WhatsAppInstanceSpec } from './inboundOptions';
export { CONVERSATION_INBOUND_EXPORTS, InboundRegistration, conversationInboundControllers, conversationInboundProviders } from './inboundProviders';
export { InboundLinkCodeHandler, InboundUpdateRouter } from './InboundUpdateRouter';
export type { InboundIdentity, InboundMessage, InboundPress, InboundUpdateContext, InboundUpdateHandler, InboundVerdict } from './InboundUpdateRouter';
export { HandshakeBudget } from './handshakeBudget';
export { BUSY, InboundWebhooks, REFUSED } from './InboundWebhooks';
export type { InboundAnswer, InboundCall } from './InboundWebhooks';
export { SLACK_API_HOST, SLACK_SPACING_MS, slackHttpClient } from './slackHttpClient';
export type { SlackHttpOptions } from './slackHttpClient';
export { WHATSAPP_API_HOST, WHATSAPP_SPACING_MS, whatsappHttpClient } from './whatsappHttpClient';
export type { WhatsAppHttpOptions } from './whatsappHttpClient';
export { WhatsAppWindows, windowOpen } from './whatsappWindows';
export { DISCORD_API_HOST, DISCORD_SPACING_MS, channelHttpClient, discordHttpClient } from './channelHttpClient';
export type { ChannelHttpDefaults, ChannelHttpOptions } from './channelHttpClient';
