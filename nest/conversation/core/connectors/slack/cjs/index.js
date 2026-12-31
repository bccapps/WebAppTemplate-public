"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildMessages = exports.blockKitOf = exports.MAX_VALUE_UNITS = exports.MAX_TEXT_UNITS = exports.MAX_SECTION_FIELDS = exports.MAX_PER_ROW = exports.MAX_LABEL_UNITS = exports.MAX_FIELD_UNITS = exports.MAX_CONTEXT_UNITS = exports.MAX_CHUNKS = exports.MAX_BUTTONS = exports.MAX_BLOCKS = exports.sanitizeMrkdwn = exports.safeUrl = exports.escapePlain = exports.decodeInbound = exports.cutSafe = exports.userRawId = exports.sentRefOf = exports.parseSentRef = exports.messageRawId = exports.isUserId = exports.isTs = exports.isTeamId = exports.isFileId = exports.isChannelId = exports.isAddress = exports.boundText = exports.INBOUND_MAX_CHARS = exports.MAX_DOWNLOAD_BYTES = exports.FILE_HOSTS = exports.failureResult = exports.isBotToken = exports.API_BASE = exports.isSlackRoute = exports.ingestSlackWebhook = exports.decodeSlackForm = exports.decodeSlackBody = exports.TIMESTAMP_HEADER = exports.SlackConnector = exports.SLACK_ACK = exports.SIGNATURE_HEADER = exports.MAX_QUEUED_PER_WORKSPACE = void 0;
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
var connector_js_1 = require("./connector.js");
Object.defineProperty(exports, "MAX_QUEUED_PER_WORKSPACE", { enumerable: true, get: function () { return connector_js_1.MAX_QUEUED_PER_WORKSPACE; } });
Object.defineProperty(exports, "SIGNATURE_HEADER", { enumerable: true, get: function () { return connector_js_1.SIGNATURE_HEADER; } });
Object.defineProperty(exports, "SLACK_ACK", { enumerable: true, get: function () { return connector_js_1.SLACK_ACK; } });
Object.defineProperty(exports, "SlackConnector", { enumerable: true, get: function () { return connector_js_1.SlackConnector; } });
Object.defineProperty(exports, "TIMESTAMP_HEADER", { enumerable: true, get: function () { return connector_js_1.TIMESTAMP_HEADER; } });
var ingest_js_1 = require("./ingest.js");
Object.defineProperty(exports, "decodeSlackBody", { enumerable: true, get: function () { return ingest_js_1.decodeSlackBody; } });
Object.defineProperty(exports, "decodeSlackForm", { enumerable: true, get: function () { return ingest_js_1.decodeSlackForm; } });
Object.defineProperty(exports, "ingestSlackWebhook", { enumerable: true, get: function () { return ingest_js_1.ingestSlackWebhook; } });
Object.defineProperty(exports, "isSlackRoute", { enumerable: true, get: function () { return ingest_js_1.isSlackRoute; } });
var slackApi_js_1 = require("./slackApi.js");
Object.defineProperty(exports, "API_BASE", { enumerable: true, get: function () { return slackApi_js_1.API_BASE; } });
Object.defineProperty(exports, "isBotToken", { enumerable: true, get: function () { return slackApi_js_1.isBotToken; } });
var failures_js_1 = require("./failures.js");
Object.defineProperty(exports, "failureResult", { enumerable: true, get: function () { return failures_js_1.failureResult; } });
var files_js_1 = require("./files.js");
Object.defineProperty(exports, "FILE_HOSTS", { enumerable: true, get: function () { return files_js_1.FILE_HOSTS; } });
Object.defineProperty(exports, "MAX_DOWNLOAD_BYTES", { enumerable: true, get: function () { return files_js_1.MAX_DOWNLOAD_BYTES; } });
var updates_js_1 = require("./updates.js");
Object.defineProperty(exports, "INBOUND_MAX_CHARS", { enumerable: true, get: function () { return updates_js_1.INBOUND_MAX_CHARS; } });
Object.defineProperty(exports, "boundText", { enumerable: true, get: function () { return updates_js_1.boundText; } });
var ids_js_1 = require("./ids.js");
Object.defineProperty(exports, "isAddress", { enumerable: true, get: function () { return ids_js_1.isAddress; } });
Object.defineProperty(exports, "isChannelId", { enumerable: true, get: function () { return ids_js_1.isChannelId; } });
Object.defineProperty(exports, "isFileId", { enumerable: true, get: function () { return ids_js_1.isFileId; } });
Object.defineProperty(exports, "isTeamId", { enumerable: true, get: function () { return ids_js_1.isTeamId; } });
Object.defineProperty(exports, "isTs", { enumerable: true, get: function () { return ids_js_1.isTs; } });
Object.defineProperty(exports, "isUserId", { enumerable: true, get: function () { return ids_js_1.isUserId; } });
Object.defineProperty(exports, "messageRawId", { enumerable: true, get: function () { return ids_js_1.messageRawId; } });
Object.defineProperty(exports, "parseSentRef", { enumerable: true, get: function () { return ids_js_1.parseSentRef; } });
Object.defineProperty(exports, "sentRefOf", { enumerable: true, get: function () { return ids_js_1.sentRefOf; } });
Object.defineProperty(exports, "userRawId", { enumerable: true, get: function () { return ids_js_1.userRawId; } });
var mrkdwn_js_1 = require("./mrkdwn.js");
Object.defineProperty(exports, "cutSafe", { enumerable: true, get: function () { return mrkdwn_js_1.cutSafe; } });
Object.defineProperty(exports, "decodeInbound", { enumerable: true, get: function () { return mrkdwn_js_1.decodeInbound; } });
Object.defineProperty(exports, "escapePlain", { enumerable: true, get: function () { return mrkdwn_js_1.escapePlain; } });
Object.defineProperty(exports, "safeUrl", { enumerable: true, get: function () { return mrkdwn_js_1.safeUrl; } });
Object.defineProperty(exports, "sanitizeMrkdwn", { enumerable: true, get: function () { return mrkdwn_js_1.sanitizeMrkdwn; } });
var blocks_js_1 = require("./blocks.js");
Object.defineProperty(exports, "MAX_BLOCKS", { enumerable: true, get: function () { return blocks_js_1.MAX_BLOCKS; } });
Object.defineProperty(exports, "MAX_BUTTONS", { enumerable: true, get: function () { return blocks_js_1.MAX_BUTTONS; } });
Object.defineProperty(exports, "MAX_CHUNKS", { enumerable: true, get: function () { return blocks_js_1.MAX_CHUNKS; } });
Object.defineProperty(exports, "MAX_CONTEXT_UNITS", { enumerable: true, get: function () { return blocks_js_1.MAX_CONTEXT_UNITS; } });
Object.defineProperty(exports, "MAX_FIELD_UNITS", { enumerable: true, get: function () { return blocks_js_1.MAX_FIELD_UNITS; } });
Object.defineProperty(exports, "MAX_LABEL_UNITS", { enumerable: true, get: function () { return blocks_js_1.MAX_LABEL_UNITS; } });
Object.defineProperty(exports, "MAX_PER_ROW", { enumerable: true, get: function () { return blocks_js_1.MAX_PER_ROW; } });
Object.defineProperty(exports, "MAX_SECTION_FIELDS", { enumerable: true, get: function () { return blocks_js_1.MAX_SECTION_FIELDS; } });
Object.defineProperty(exports, "MAX_TEXT_UNITS", { enumerable: true, get: function () { return blocks_js_1.MAX_TEXT_UNITS; } });
Object.defineProperty(exports, "MAX_VALUE_UNITS", { enumerable: true, get: function () { return blocks_js_1.MAX_VALUE_UNITS; } });
Object.defineProperty(exports, "blockKitOf", { enumerable: true, get: function () { return blocks_js_1.blockKitOf; } });
Object.defineProperty(exports, "buildMessages", { enumerable: true, get: function () { return blocks_js_1.buildMessages; } });
