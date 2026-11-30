"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.fileNameOf = exports.MAX_UPLOAD_BYTES = exports.MAX_PHOTO_BYTES = exports.MAX_CAPTION_CHARS = exports.MAX_ATTACHMENTS = exports.MAX_DOWNLOAD_BYTES = exports.MAX_DEADLINE_MS = exports.DEFAULT_DOWNLOAD_DEADLINE_MS = exports.MAX_PER_ROW = exports.MAX_MESSAGE_UNITS = exports.MAX_LABEL_UNITS = exports.MAX_CHUNKS = exports.MAX_BUTTONS = exports.verifyLegacyPress = exports.parseLegacyCallback = exports.isLegacyData = exports.checkedLegacyPolicy = exports.LegacyVerifier = exports.LEGACY_PREFIX = exports.LEGACY_KEY_BYTES = exports.messageRawId = exports.isLinkCode = exports.boundText = exports.INBOUND_MAX_CHARS = exports.freshUpdates = exports.TelegramPollError = exports.POLL_TIMEOUT_SEC = exports.POLL_LIMIT = exports.MIN_SPACING_MS = exports.ALLOWED_UPDATES = exports.pollCodeOf = exports.failureResult = exports.backoffMs = exports.isBotToken = exports.botIdOf = exports.TelegramConnector = exports.SECRET_HEADER = exports.MAX_QUEUED_PER_BOT = void 0;
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
var connector_js_1 = require("./connector.js");
Object.defineProperty(exports, "MAX_QUEUED_PER_BOT", { enumerable: true, get: function () { return connector_js_1.MAX_QUEUED_PER_BOT; } });
Object.defineProperty(exports, "SECRET_HEADER", { enumerable: true, get: function () { return connector_js_1.SECRET_HEADER; } });
Object.defineProperty(exports, "TelegramConnector", { enumerable: true, get: function () { return connector_js_1.TelegramConnector; } });
var botApi_js_1 = require("./botApi.js");
Object.defineProperty(exports, "botIdOf", { enumerable: true, get: function () { return botApi_js_1.botIdOf; } });
Object.defineProperty(exports, "isBotToken", { enumerable: true, get: function () { return botApi_js_1.isBotToken; } });
var failures_js_1 = require("./failures.js");
Object.defineProperty(exports, "backoffMs", { enumerable: true, get: function () { return failures_js_1.backoffMs; } });
Object.defineProperty(exports, "failureResult", { enumerable: true, get: function () { return failures_js_1.failureResult; } });
Object.defineProperty(exports, "pollCodeOf", { enumerable: true, get: function () { return failures_js_1.pollCodeOf; } });
var poller_js_1 = require("./poller.js");
Object.defineProperty(exports, "ALLOWED_UPDATES", { enumerable: true, get: function () { return poller_js_1.ALLOWED_UPDATES; } });
Object.defineProperty(exports, "MIN_SPACING_MS", { enumerable: true, get: function () { return poller_js_1.MIN_SPACING_MS; } });
Object.defineProperty(exports, "POLL_LIMIT", { enumerable: true, get: function () { return poller_js_1.POLL_LIMIT; } });
Object.defineProperty(exports, "POLL_TIMEOUT_SEC", { enumerable: true, get: function () { return poller_js_1.POLL_TIMEOUT_SEC; } });
Object.defineProperty(exports, "TelegramPollError", { enumerable: true, get: function () { return poller_js_1.TelegramPollError; } });
Object.defineProperty(exports, "freshUpdates", { enumerable: true, get: function () { return poller_js_1.freshUpdates; } });
var updates_js_1 = require("./updates.js");
Object.defineProperty(exports, "INBOUND_MAX_CHARS", { enumerable: true, get: function () { return updates_js_1.INBOUND_MAX_CHARS; } });
Object.defineProperty(exports, "boundText", { enumerable: true, get: function () { return updates_js_1.boundText; } });
Object.defineProperty(exports, "isLinkCode", { enumerable: true, get: function () { return updates_js_1.isLinkCode; } });
Object.defineProperty(exports, "messageRawId", { enumerable: true, get: function () { return updates_js_1.messageRawId; } });
var legacy_js_1 = require("./legacy.js");
Object.defineProperty(exports, "LEGACY_KEY_BYTES", { enumerable: true, get: function () { return legacy_js_1.LEGACY_KEY_BYTES; } });
Object.defineProperty(exports, "LEGACY_PREFIX", { enumerable: true, get: function () { return legacy_js_1.LEGACY_PREFIX; } });
Object.defineProperty(exports, "LegacyVerifier", { enumerable: true, get: function () { return legacy_js_1.LegacyVerifier; } });
Object.defineProperty(exports, "checkedLegacyPolicy", { enumerable: true, get: function () { return legacy_js_1.checkedLegacyPolicy; } });
Object.defineProperty(exports, "isLegacyData", { enumerable: true, get: function () { return legacy_js_1.isLegacyData; } });
Object.defineProperty(exports, "parseLegacyCallback", { enumerable: true, get: function () { return legacy_js_1.parseLegacyCallback; } });
Object.defineProperty(exports, "verifyLegacyPress", { enumerable: true, get: function () { return legacy_js_1.verifyLegacyPress; } });
var outbound_js_1 = require("./outbound.js");
Object.defineProperty(exports, "MAX_BUTTONS", { enumerable: true, get: function () { return outbound_js_1.MAX_BUTTONS; } });
Object.defineProperty(exports, "MAX_CHUNKS", { enumerable: true, get: function () { return outbound_js_1.MAX_CHUNKS; } });
Object.defineProperty(exports, "MAX_LABEL_UNITS", { enumerable: true, get: function () { return outbound_js_1.MAX_LABEL_UNITS; } });
Object.defineProperty(exports, "MAX_MESSAGE_UNITS", { enumerable: true, get: function () { return outbound_js_1.MAX_MESSAGE_UNITS; } });
Object.defineProperty(exports, "MAX_PER_ROW", { enumerable: true, get: function () { return outbound_js_1.MAX_PER_ROW; } });
var files_js_1 = require("./files.js");
Object.defineProperty(exports, "DEFAULT_DOWNLOAD_DEADLINE_MS", { enumerable: true, get: function () { return files_js_1.DEFAULT_DOWNLOAD_DEADLINE_MS; } });
Object.defineProperty(exports, "MAX_DEADLINE_MS", { enumerable: true, get: function () { return files_js_1.MAX_DEADLINE_MS; } });
Object.defineProperty(exports, "MAX_DOWNLOAD_BYTES", { enumerable: true, get: function () { return files_js_1.MAX_DOWNLOAD_BYTES; } });
var uploads_js_1 = require("./uploads.js");
Object.defineProperty(exports, "MAX_ATTACHMENTS", { enumerable: true, get: function () { return uploads_js_1.MAX_ATTACHMENTS; } });
Object.defineProperty(exports, "MAX_CAPTION_CHARS", { enumerable: true, get: function () { return uploads_js_1.MAX_CAPTION_CHARS; } });
Object.defineProperty(exports, "MAX_PHOTO_BYTES", { enumerable: true, get: function () { return uploads_js_1.MAX_PHOTO_BYTES; } });
Object.defineProperty(exports, "MAX_UPLOAD_BYTES", { enumerable: true, get: function () { return uploads_js_1.MAX_UPLOAD_BYTES; } });
Object.defineProperty(exports, "fileNameOf", { enumerable: true, get: function () { return uploads_js_1.fileNameOf; } });
