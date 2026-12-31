"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.replyButtons = exports.buildMessages = exports.MAX_TEXT_UNITS = exports.MAX_CHUNKS = exports.MAX_BUTTON_TITLE_UNITS = exports.MAX_BUTTON_ID_UNITS = exports.MAX_BUTTON_BODY_UNITS = exports.MAX_BUTTONS = exports.splitTail = exports.neutralizeMarkup = exports.dropJoinersNearLinks = exports.dropControls = exports.cutSafe = exports.boundCodePoints = exports.userRawId = exports.updateRawId = exports.messageRawId = exports.isWamid = exports.isWaId = exports.isPhoneNumberId = exports.isMediaId = exports.statusCode = exports.boundText = exports.MAX_UPDATES = exports.INBOUND_MAX_CHARS = exports.FUTURE_SKEW_MS = exports.isWindowClosed = exports.WINDOW_MS = exports.MAX_TEMPLATE_PARAM_UNITS = exports.MAX_TEMPLATE_PARAMS = exports.MAX_DOWNLOAD_BYTES = exports.FILE_HOSTS = exports.statusFailureCode = exports.graphErrorSubcode = exports.graphErrorCode = exports.failureResult = exports.SEND_UNCONFIRMED = exports.OUTSIDE_WINDOW = exports.isApiVersion = exports.isAccessToken = exports.API_HOST = exports.WhatsAppConnector = exports.SIGNATURE_HEADER = exports.MAX_QUEUED_PER_NUMBER = exports.DEFAULT_MAX_MESSAGE_AGE_MS = void 0;
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
var connector_js_1 = require("./connector.js");
Object.defineProperty(exports, "DEFAULT_MAX_MESSAGE_AGE_MS", { enumerable: true, get: function () { return connector_js_1.DEFAULT_MAX_MESSAGE_AGE_MS; } });
Object.defineProperty(exports, "MAX_QUEUED_PER_NUMBER", { enumerable: true, get: function () { return connector_js_1.MAX_QUEUED_PER_NUMBER; } });
Object.defineProperty(exports, "SIGNATURE_HEADER", { enumerable: true, get: function () { return connector_js_1.SIGNATURE_HEADER; } });
Object.defineProperty(exports, "WhatsAppConnector", { enumerable: true, get: function () { return connector_js_1.WhatsAppConnector; } });
var api_js_1 = require("./api.js");
Object.defineProperty(exports, "API_HOST", { enumerable: true, get: function () { return api_js_1.API_HOST; } });
Object.defineProperty(exports, "isAccessToken", { enumerable: true, get: function () { return api_js_1.isAccessToken; } });
Object.defineProperty(exports, "isApiVersion", { enumerable: true, get: function () { return api_js_1.isApiVersion; } });
var failures_js_1 = require("./failures.js");
Object.defineProperty(exports, "OUTSIDE_WINDOW", { enumerable: true, get: function () { return failures_js_1.OUTSIDE_WINDOW; } });
Object.defineProperty(exports, "SEND_UNCONFIRMED", { enumerable: true, get: function () { return failures_js_1.SEND_UNCONFIRMED; } });
Object.defineProperty(exports, "failureResult", { enumerable: true, get: function () { return failures_js_1.failureResult; } });
Object.defineProperty(exports, "graphErrorCode", { enumerable: true, get: function () { return failures_js_1.graphErrorCode; } });
Object.defineProperty(exports, "graphErrorSubcode", { enumerable: true, get: function () { return failures_js_1.graphErrorSubcode; } });
Object.defineProperty(exports, "statusFailureCode", { enumerable: true, get: function () { return failures_js_1.statusFailureCode; } });
var files_js_1 = require("./files.js");
Object.defineProperty(exports, "FILE_HOSTS", { enumerable: true, get: function () { return files_js_1.FILE_HOSTS; } });
Object.defineProperty(exports, "MAX_DOWNLOAD_BYTES", { enumerable: true, get: function () { return files_js_1.MAX_DOWNLOAD_BYTES; } });
var sender_js_1 = require("./sender.js");
Object.defineProperty(exports, "MAX_TEMPLATE_PARAMS", { enumerable: true, get: function () { return sender_js_1.MAX_TEMPLATE_PARAMS; } });
Object.defineProperty(exports, "MAX_TEMPLATE_PARAM_UNITS", { enumerable: true, get: function () { return sender_js_1.MAX_TEMPLATE_PARAM_UNITS; } });
var window_js_1 = require("./window.js");
Object.defineProperty(exports, "WINDOW_MS", { enumerable: true, get: function () { return window_js_1.WINDOW_MS; } });
Object.defineProperty(exports, "isWindowClosed", { enumerable: true, get: function () { return window_js_1.isWindowClosed; } });
var updates_js_1 = require("./updates.js");
Object.defineProperty(exports, "FUTURE_SKEW_MS", { enumerable: true, get: function () { return updates_js_1.FUTURE_SKEW_MS; } });
Object.defineProperty(exports, "INBOUND_MAX_CHARS", { enumerable: true, get: function () { return updates_js_1.INBOUND_MAX_CHARS; } });
Object.defineProperty(exports, "MAX_UPDATES", { enumerable: true, get: function () { return updates_js_1.MAX_UPDATES; } });
Object.defineProperty(exports, "boundText", { enumerable: true, get: function () { return updates_js_1.boundText; } });
Object.defineProperty(exports, "statusCode", { enumerable: true, get: function () { return updates_js_1.statusCode; } });
var ids_js_1 = require("./ids.js");
Object.defineProperty(exports, "isMediaId", { enumerable: true, get: function () { return ids_js_1.isMediaId; } });
Object.defineProperty(exports, "isPhoneNumberId", { enumerable: true, get: function () { return ids_js_1.isPhoneNumberId; } });
Object.defineProperty(exports, "isWaId", { enumerable: true, get: function () { return ids_js_1.isWaId; } });
Object.defineProperty(exports, "isWamid", { enumerable: true, get: function () { return ids_js_1.isWamid; } });
Object.defineProperty(exports, "messageRawId", { enumerable: true, get: function () { return ids_js_1.messageRawId; } });
Object.defineProperty(exports, "updateRawId", { enumerable: true, get: function () { return ids_js_1.updateRawId; } });
Object.defineProperty(exports, "userRawId", { enumerable: true, get: function () { return ids_js_1.userRawId; } });
var format_js_1 = require("./format.js");
Object.defineProperty(exports, "boundCodePoints", { enumerable: true, get: function () { return format_js_1.boundCodePoints; } });
Object.defineProperty(exports, "cutSafe", { enumerable: true, get: function () { return format_js_1.cutSafe; } });
Object.defineProperty(exports, "dropControls", { enumerable: true, get: function () { return format_js_1.dropControls; } });
Object.defineProperty(exports, "dropJoinersNearLinks", { enumerable: true, get: function () { return format_js_1.dropJoinersNearLinks; } });
Object.defineProperty(exports, "neutralizeMarkup", { enumerable: true, get: function () { return format_js_1.neutralizeMarkup; } });
Object.defineProperty(exports, "splitTail", { enumerable: true, get: function () { return format_js_1.splitTail; } });
var messages_js_1 = require("./messages.js");
Object.defineProperty(exports, "MAX_BUTTONS", { enumerable: true, get: function () { return messages_js_1.MAX_BUTTONS; } });
Object.defineProperty(exports, "MAX_BUTTON_BODY_UNITS", { enumerable: true, get: function () { return messages_js_1.MAX_BUTTON_BODY_UNITS; } });
Object.defineProperty(exports, "MAX_BUTTON_ID_UNITS", { enumerable: true, get: function () { return messages_js_1.MAX_BUTTON_ID_UNITS; } });
Object.defineProperty(exports, "MAX_BUTTON_TITLE_UNITS", { enumerable: true, get: function () { return messages_js_1.MAX_BUTTON_TITLE_UNITS; } });
Object.defineProperty(exports, "MAX_CHUNKS", { enumerable: true, get: function () { return messages_js_1.MAX_CHUNKS; } });
Object.defineProperty(exports, "MAX_TEXT_UNITS", { enumerable: true, get: function () { return messages_js_1.MAX_TEXT_UNITS; } });
Object.defineProperty(exports, "buildMessages", { enumerable: true, get: function () { return messages_js_1.buildMessages; } });
Object.defineProperty(exports, "replyButtons", { enumerable: true, get: function () { return messages_js_1.replyButtons; } });
