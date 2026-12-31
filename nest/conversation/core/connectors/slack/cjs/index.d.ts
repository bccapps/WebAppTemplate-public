/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
export { MAX_QUEUED_PER_WORKSPACE, SIGNATURE_HEADER, SLACK_ACK, SlackConnector, TIMESTAMP_HEADER } from './connector.js';
export type { SlackConnectorOptions } from './connector.js';
export { decodeSlackBody, decodeSlackForm, ingestSlackWebhook, isSlackRoute } from './ingest.js';
export type { SlackFormRoute, SlackIngestOptions, SlackRoute } from './ingest.js';
export { API_BASE, isBotToken } from './slackApi.js';
export type { SlackFailure, SlackFailureKind } from './slackApi.js';
export { failureResult } from './failures.js';
export { FILE_HOSTS, MAX_DOWNLOAD_BYTES } from './files.js';
export { INBOUND_MAX_CHARS, boundText } from './updates.js';
export { isAddress, isChannelId, isFileId, isTeamId, isTs, isUserId, messageRawId, parseSentRef, sentRefOf, userRawId } from './ids.js';
export { cutSafe, decodeInbound, escapePlain, safeUrl, sanitizeMrkdwn } from './mrkdwn.js';
export { MAX_BLOCKS, MAX_BUTTONS, MAX_CHUNKS, MAX_CONTEXT_UNITS, MAX_FIELD_UNITS, MAX_LABEL_UNITS, MAX_PER_ROW, MAX_SECTION_FIELDS, MAX_TEXT_UNITS, MAX_VALUE_UNITS, blockKitOf, buildMessages } from './blocks.js';
export type { SlackBlock, SlackMessage } from './blocks.js';
