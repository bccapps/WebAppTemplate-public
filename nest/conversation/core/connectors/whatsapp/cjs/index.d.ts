/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
export { DEFAULT_MAX_MESSAGE_AGE_MS, MAX_QUEUED_PER_NUMBER, SIGNATURE_HEADER, WhatsAppConnector } from './connector.js';
export type { VerificationAnswer, WhatsAppConnectorOptions } from './connector.js';
export { API_HOST, isAccessToken, isApiVersion } from './api.js';
export { OUTSIDE_WINDOW, SEND_UNCONFIRMED, failureResult, graphErrorCode, graphErrorSubcode, statusFailureCode } from './failures.js';
export { FILE_HOSTS, MAX_DOWNLOAD_BYTES } from './files.js';
export { MAX_TEMPLATE_PARAMS, MAX_TEMPLATE_PARAM_UNITS } from './sender.js';
export type { TemplateRequest } from './sender.js';
export { WINDOW_MS, isWindowClosed } from './window.js';
export type { WindowPort } from './window.js';
export { FUTURE_SKEW_MS, INBOUND_MAX_CHARS, MAX_UPDATES, boundText, statusCode } from './updates.js';
export { isMediaId, isPhoneNumberId, isWaId, isWamid, messageRawId, updateRawId, userRawId } from './ids.js';
export { boundCodePoints, cutSafe, dropControls, dropJoinersNearLinks, neutralizeMarkup, splitTail } from './format.js';
export { MAX_BUTTONS, MAX_BUTTON_BODY_UNITS, MAX_BUTTON_ID_UNITS, MAX_BUTTON_TITLE_UNITS, MAX_CHUNKS, MAX_TEXT_UNITS, buildMessages, replyButtons, } from './messages.js';
export type { ReplyButton, WhatsAppMessage } from './messages.js';
