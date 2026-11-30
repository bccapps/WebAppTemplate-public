/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
export { MAX_QUEUED_PER_BOT, SECRET_HEADER, TelegramConnector } from './connector.js';
export type { TelegramConnectorOptions } from './connector.js';
export { botIdOf, isBotToken } from './botApi.js';
export type { BotFailure, BotFailureKind } from './botApi.js';
export { backoffMs, failureResult, pollCodeOf } from './failures.js';
export { ALLOWED_UPDATES, MIN_SPACING_MS, POLL_LIMIT, POLL_TIMEOUT_SEC, TelegramPollError, freshUpdates } from './poller.js';
export type { PollHealth } from './poller.js';
export { INBOUND_MAX_CHARS, boundText, isLinkCode, messageRawId } from './updates.js';
export { LEGACY_KEY_BYTES, LEGACY_PREFIX, LegacyVerifier, checkedLegacyPolicy, isLegacyData, parseLegacyCallback, verifyLegacyPress } from './legacy.js';
export type { LegacyCallback, LegacyPolicy, LegacyRefusal, LegacyVerdict } from './legacy.js';
export { MAX_BUTTONS, MAX_CHUNKS, MAX_LABEL_UNITS, MAX_MESSAGE_UNITS, MAX_PER_ROW } from './outbound.js';
export { DEFAULT_DOWNLOAD_DEADLINE_MS, MAX_DEADLINE_MS, MAX_DOWNLOAD_BYTES } from './files.js';
export type { AttachmentFetch, BotIdentity, FetchAttachmentOptions, FilePort } from './files.js';
export { MAX_ATTACHMENTS, MAX_CAPTION_CHARS, MAX_PHOTO_BYTES, MAX_UPLOAD_BYTES, fileNameOf } from './uploads.js';
export type { FileKind, UploadFile, UploadOptions } from './uploads.js';
