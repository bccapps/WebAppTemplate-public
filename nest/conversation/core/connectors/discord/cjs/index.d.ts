/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
export { DiscordConnector, MAX_QUEUED_PER_APPLICATION, REPLAY_WINDOW_MS, SIGNATURE_HEADER, TIMESTAMP_HEADER } from './connector.js';
export type { DiscordConnectorOptions } from './connector.js';
export { answerOf, interactionAnswer, interactionNotices, refusalAnswer } from './answers.js';
export type { CompleteAnswer, InteractionNotices } from './answers.js';
export { API_BASE, DEFAULT_USER_AGENT, USER_AGENT_SHAPE, isBotToken } from './discordApi.js';
export type { DiscordFailure, DiscordFailureKind } from './discordApi.js';
export { failureResult } from './failures.js';
export { INBOUND_MAX_CHARS, MAX_ARGS, PONG_BODY } from './updates.js';
export { isInteractionToken, isSnowflake, messageRawId, parseAddress, parseSentRef, sentRefOf, snowflakeMs, userAddress, userRawId } from './ids.js';
export { boundCodePoints, cleanInbound, cutSafe, defuse, escapeMarkdown, sanitizeMd, splitSafe, splitSanitized } from './md.js';
export { MAX_BUTTONS, MAX_CHUNKS, MAX_CONTENT_UNITS, MAX_CUSTOM_ID_UNITS, MAX_DESCRIPTION_UNITS, MAX_EMBEDS, MAX_EMBED_TOTAL_UNITS, MAX_FIELDS, MAX_FIELD_NAME_UNITS, MAX_FIELD_VALUE_UNITS, MAX_LABEL_UNITS, MAX_MESSAGES, MAX_PER_ROW, MAX_ROWS, MAX_TITLE_UNITS, actionRows, buildMessages, richOf, } from './blocks.js';
export type { ActionRow, DiscordButton, DiscordEmbed, DiscordField, DiscordMessage } from './blocks.js';
