"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.actionRows = exports.MAX_TITLE_UNITS = exports.MAX_ROWS = exports.MAX_PER_ROW = exports.MAX_MESSAGES = exports.MAX_LABEL_UNITS = exports.MAX_FIELD_VALUE_UNITS = exports.MAX_FIELD_NAME_UNITS = exports.MAX_FIELDS = exports.MAX_EMBED_TOTAL_UNITS = exports.MAX_EMBEDS = exports.MAX_DESCRIPTION_UNITS = exports.MAX_CUSTOM_ID_UNITS = exports.MAX_CONTENT_UNITS = exports.MAX_CHUNKS = exports.MAX_BUTTONS = exports.splitSanitized = exports.splitSafe = exports.sanitizeMd = exports.escapeMarkdown = exports.defuse = exports.cutSafe = exports.cleanInbound = exports.boundCodePoints = exports.userRawId = exports.userAddress = exports.snowflakeMs = exports.sentRefOf = exports.parseSentRef = exports.parseAddress = exports.messageRawId = exports.isSnowflake = exports.isInteractionToken = exports.PONG_BODY = exports.MAX_ARGS = exports.INBOUND_MAX_CHARS = exports.failureResult = exports.isBotToken = exports.USER_AGENT_SHAPE = exports.DEFAULT_USER_AGENT = exports.API_BASE = exports.refusalAnswer = exports.interactionNotices = exports.interactionAnswer = exports.answerOf = exports.TIMESTAMP_HEADER = exports.SIGNATURE_HEADER = exports.REPLAY_WINDOW_MS = exports.MAX_QUEUED_PER_APPLICATION = exports.DiscordConnector = void 0;
exports.richOf = exports.buildMessages = void 0;
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
var connector_js_1 = require("./connector.js");
Object.defineProperty(exports, "DiscordConnector", { enumerable: true, get: function () { return connector_js_1.DiscordConnector; } });
Object.defineProperty(exports, "MAX_QUEUED_PER_APPLICATION", { enumerable: true, get: function () { return connector_js_1.MAX_QUEUED_PER_APPLICATION; } });
Object.defineProperty(exports, "REPLAY_WINDOW_MS", { enumerable: true, get: function () { return connector_js_1.REPLAY_WINDOW_MS; } });
Object.defineProperty(exports, "SIGNATURE_HEADER", { enumerable: true, get: function () { return connector_js_1.SIGNATURE_HEADER; } });
Object.defineProperty(exports, "TIMESTAMP_HEADER", { enumerable: true, get: function () { return connector_js_1.TIMESTAMP_HEADER; } });
var answers_js_1 = require("./answers.js");
Object.defineProperty(exports, "answerOf", { enumerable: true, get: function () { return answers_js_1.answerOf; } });
Object.defineProperty(exports, "interactionAnswer", { enumerable: true, get: function () { return answers_js_1.interactionAnswer; } });
Object.defineProperty(exports, "interactionNotices", { enumerable: true, get: function () { return answers_js_1.interactionNotices; } });
Object.defineProperty(exports, "refusalAnswer", { enumerable: true, get: function () { return answers_js_1.refusalAnswer; } });
var discordApi_js_1 = require("./discordApi.js");
Object.defineProperty(exports, "API_BASE", { enumerable: true, get: function () { return discordApi_js_1.API_BASE; } });
Object.defineProperty(exports, "DEFAULT_USER_AGENT", { enumerable: true, get: function () { return discordApi_js_1.DEFAULT_USER_AGENT; } });
Object.defineProperty(exports, "USER_AGENT_SHAPE", { enumerable: true, get: function () { return discordApi_js_1.USER_AGENT_SHAPE; } });
Object.defineProperty(exports, "isBotToken", { enumerable: true, get: function () { return discordApi_js_1.isBotToken; } });
var failures_js_1 = require("./failures.js");
Object.defineProperty(exports, "failureResult", { enumerable: true, get: function () { return failures_js_1.failureResult; } });
var updates_js_1 = require("./updates.js");
Object.defineProperty(exports, "INBOUND_MAX_CHARS", { enumerable: true, get: function () { return updates_js_1.INBOUND_MAX_CHARS; } });
Object.defineProperty(exports, "MAX_ARGS", { enumerable: true, get: function () { return updates_js_1.MAX_ARGS; } });
Object.defineProperty(exports, "PONG_BODY", { enumerable: true, get: function () { return updates_js_1.PONG_BODY; } });
var ids_js_1 = require("./ids.js");
Object.defineProperty(exports, "isInteractionToken", { enumerable: true, get: function () { return ids_js_1.isInteractionToken; } });
Object.defineProperty(exports, "isSnowflake", { enumerable: true, get: function () { return ids_js_1.isSnowflake; } });
Object.defineProperty(exports, "messageRawId", { enumerable: true, get: function () { return ids_js_1.messageRawId; } });
Object.defineProperty(exports, "parseAddress", { enumerable: true, get: function () { return ids_js_1.parseAddress; } });
Object.defineProperty(exports, "parseSentRef", { enumerable: true, get: function () { return ids_js_1.parseSentRef; } });
Object.defineProperty(exports, "sentRefOf", { enumerable: true, get: function () { return ids_js_1.sentRefOf; } });
Object.defineProperty(exports, "snowflakeMs", { enumerable: true, get: function () { return ids_js_1.snowflakeMs; } });
Object.defineProperty(exports, "userAddress", { enumerable: true, get: function () { return ids_js_1.userAddress; } });
Object.defineProperty(exports, "userRawId", { enumerable: true, get: function () { return ids_js_1.userRawId; } });
var md_js_1 = require("./md.js");
Object.defineProperty(exports, "boundCodePoints", { enumerable: true, get: function () { return md_js_1.boundCodePoints; } });
Object.defineProperty(exports, "cleanInbound", { enumerable: true, get: function () { return md_js_1.cleanInbound; } });
Object.defineProperty(exports, "cutSafe", { enumerable: true, get: function () { return md_js_1.cutSafe; } });
Object.defineProperty(exports, "defuse", { enumerable: true, get: function () { return md_js_1.defuse; } });
Object.defineProperty(exports, "escapeMarkdown", { enumerable: true, get: function () { return md_js_1.escapeMarkdown; } });
Object.defineProperty(exports, "sanitizeMd", { enumerable: true, get: function () { return md_js_1.sanitizeMd; } });
Object.defineProperty(exports, "splitSafe", { enumerable: true, get: function () { return md_js_1.splitSafe; } });
Object.defineProperty(exports, "splitSanitized", { enumerable: true, get: function () { return md_js_1.splitSanitized; } });
var blocks_js_1 = require("./blocks.js");
Object.defineProperty(exports, "MAX_BUTTONS", { enumerable: true, get: function () { return blocks_js_1.MAX_BUTTONS; } });
Object.defineProperty(exports, "MAX_CHUNKS", { enumerable: true, get: function () { return blocks_js_1.MAX_CHUNKS; } });
Object.defineProperty(exports, "MAX_CONTENT_UNITS", { enumerable: true, get: function () { return blocks_js_1.MAX_CONTENT_UNITS; } });
Object.defineProperty(exports, "MAX_CUSTOM_ID_UNITS", { enumerable: true, get: function () { return blocks_js_1.MAX_CUSTOM_ID_UNITS; } });
Object.defineProperty(exports, "MAX_DESCRIPTION_UNITS", { enumerable: true, get: function () { return blocks_js_1.MAX_DESCRIPTION_UNITS; } });
Object.defineProperty(exports, "MAX_EMBEDS", { enumerable: true, get: function () { return blocks_js_1.MAX_EMBEDS; } });
Object.defineProperty(exports, "MAX_EMBED_TOTAL_UNITS", { enumerable: true, get: function () { return blocks_js_1.MAX_EMBED_TOTAL_UNITS; } });
Object.defineProperty(exports, "MAX_FIELDS", { enumerable: true, get: function () { return blocks_js_1.MAX_FIELDS; } });
Object.defineProperty(exports, "MAX_FIELD_NAME_UNITS", { enumerable: true, get: function () { return blocks_js_1.MAX_FIELD_NAME_UNITS; } });
Object.defineProperty(exports, "MAX_FIELD_VALUE_UNITS", { enumerable: true, get: function () { return blocks_js_1.MAX_FIELD_VALUE_UNITS; } });
Object.defineProperty(exports, "MAX_LABEL_UNITS", { enumerable: true, get: function () { return blocks_js_1.MAX_LABEL_UNITS; } });
Object.defineProperty(exports, "MAX_MESSAGES", { enumerable: true, get: function () { return blocks_js_1.MAX_MESSAGES; } });
Object.defineProperty(exports, "MAX_PER_ROW", { enumerable: true, get: function () { return blocks_js_1.MAX_PER_ROW; } });
Object.defineProperty(exports, "MAX_ROWS", { enumerable: true, get: function () { return blocks_js_1.MAX_ROWS; } });
Object.defineProperty(exports, "MAX_TITLE_UNITS", { enumerable: true, get: function () { return blocks_js_1.MAX_TITLE_UNITS; } });
Object.defineProperty(exports, "actionRows", { enumerable: true, get: function () { return blocks_js_1.actionRows; } });
Object.defineProperty(exports, "buildMessages", { enumerable: true, get: function () { return blocks_js_1.buildMessages; } });
Object.defineProperty(exports, "richOf", { enumerable: true, get: function () { return blocks_js_1.richOf; } });
