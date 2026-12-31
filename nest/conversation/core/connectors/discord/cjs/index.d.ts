/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
export { DiscordConnector, MAX_QUEUED_PER_APPLICATION, REPLAY_WINDOW_MS, SIGNATURE_HEADER, TIMESTAMP_HEADER } from './connector.js';
export type { DiscordConnectorOptions, DiscordGatewayOptions } from './connector.js';
export { MAX_RESUME_FAILURES, MAX_SERVER_CHARS, MAX_SERVER_EVENTS, MIN_IDENTIFIES_LEFT, YOUNG_SESSION_MS } from './gateway.js';
export { CONTENT_INTENT, GATEWAY_INTENTS, RENEW_CHECK_MS, SERVER_INTENTS, VOICE_INTENT, contentAllowed } from './gatewayIntents.js';
export { MAX_PENDING_LEAVES, MAX_VOICE_JOINS, MAX_VOICE_JOINS_PER_SERVER, MAX_VOICE_PER_SERVER, MAX_VOICE_PRESENCES, MAX_VOICE_SENDS, VOICE_SEND_WINDOW_MS } from './voice.js';
export type { VoiceAdapterCreator, VoiceAdapterMethods, VoicePresence, VoiceStateRequest } from './voice.js';
export type { ServerChange } from './gatewayIntents.js';
export { DiscordServers, MAX_SALONS_PER_CATEGORY, MAX_SALON_NAME, MAX_SALON_TOPIC, SALON_ACCESS, SERVER_PERMISSIONS, VOICE_ACCESS, salonNameOf, voiceNameOf } from './servers.js';
export type { DiscordSalon, DiscordServer, SalonChange, SalonSpec, ServersOutcome } from './servers.js';
export type { GatewayEvent, GatewayFailure } from './gateway.js';
export { MAX_FRAME_CHARS, READY_TIMEOUT_MS, RESUMABLE_CLOSE } from './gatewayConnection.js';
export type { GatewaySocket, GatewaySocketFactory } from './gatewayConnection.js';
export { formatPosition, gatewayHostOf, parsePosition } from './gatewaySession.js';
export type { GatewaySession } from './gatewaySession.js';
export { GATEWAY_BATCH } from './messages.js';
export type { GatewayBatch } from './messages.js';
export { DiscordPollError, MAX_EVENTS, MIN_SPACING_MS, POLL_WAIT_MS, backoffMs } from './poller.js';
export type { PollHealth } from './poller.js';
export { FILE_HOSTS, MAX_DOWNLOAD_BYTES, MAX_FILES, MAX_UPLOAD_BYTES } from './files.js';
export type { AttachmentFetch, FetchAttachmentOptions } from './files.js';
export { answerOf, interactionAnswer, interactionNotices, refusalAnswer } from './answers.js';
export type { CompleteAnswer, InteractionNotices } from './answers.js';
export { API_BASE, DEFAULT_USER_AGENT, USER_AGENT_SHAPE, isBotToken } from './discordApi.js';
export type { DiscordFailure, DiscordFailureKind } from './discordApi.js';
export { allowMessageContent, readApplication } from './application.js';
export type { ApplicationOptions, ApplicationOutcome, DiscordApplication } from './application.js';
export { failureResult } from './failures.js';
export { INBOUND_MAX_CHARS, MAX_ARGS, PONG_BODY } from './updates.js';
export { attachmentRefOf, isInteractionToken, isSnowflake, messageRawId, parseAddress, parseAttachmentRef, parseSentRef, sentRefOf, snowflakeMs, userAddress, userRawId } from './ids.js';
export { boundCodePoints, cleanInbound, cutSafe, defuse, escapeMarkdown, sanitizeMd, splitSafe, splitSanitized } from './md.js';
export { MAX_BUTTONS, MAX_CHUNKS, MAX_CONTENT_UNITS, MAX_CUSTOM_ID_UNITS, MAX_DESCRIPTION_UNITS, MAX_EMBEDS, MAX_EMBED_TOTAL_UNITS, MAX_FIELDS, MAX_FIELD_NAME_UNITS, MAX_FIELD_VALUE_UNITS, MAX_LABEL_UNITS, MAX_MESSAGES, MAX_PER_ROW, MAX_ROWS, MAX_TITLE_UNITS, actionRows, buildMessages, richOf, } from './blocks.js';
export type { ActionRow, DiscordButton, DiscordEmbed, DiscordField, DiscordMessage } from './blocks.js';
