"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.daemonAccountOf = exports.MAX_NOTIFICATIONS = exports.BATCH_KIND = exports.isSignalTransport = exports.isTrustedEntry = exports.isSafeUnixSocket = exports.isSafeAncestor = exports.connectSignalTransport = exports.SignalSocketTransport = exports.recipientOf = exports.SEND_TIMEOUT_MS = exports.MAX_TEXT_UNITS = exports.MAX_CHUNKS = exports.decodeLines = exports.SignalPollError = exports.POLL_WAIT_MS = exports.MIN_SPACING_MS = exports.MAX_LINE_CHARS = exports.ACCOUNT_MISMATCH = exports.LineReader = exports.replyBytesOf = exports.parseAttachmentRef = exports.attachmentRefOf = exports.MAX_DOWNLOAD_BYTES = exports.uuidOf = exports.userRawId = exports.updateRawId = exports.messageRawId = exports.looksLikePhoneNumber = exports.isSignalTimestamp = exports.isPhoneNumber = exports.isInstanceLabel = exports.dropControls = exports.commandOf = exports.boundText = exports.INBOUND_MAX_CHARS = exports.pollCodeOf = exports.interpretSendReply = exports.backoffMs = exports.UNTRUSTED_IDENTITY = exports.PROOF_REQUIRED = exports.SEND_UNCONFIRMED = exports.parseSignalEndpoint = exports.isLoopbackLiteral = exports.MAX_SOCKET_PATH_BYTES = exports.SignalConnector = exports.MIN_SEND_SPACING_MS = exports.MAX_QUEUED = exports.DEFAULT_SEND_SPACING_MS = exports.SignalAccountGuard = void 0;
exports.readNotification = exports.parseSignalBody = exports.parseNotification = void 0;
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
var accountGuard_js_1 = require("./accountGuard.js");
Object.defineProperty(exports, "SignalAccountGuard", { enumerable: true, get: function () { return accountGuard_js_1.SignalAccountGuard; } });
var connector_js_1 = require("./connector.js");
Object.defineProperty(exports, "DEFAULT_SEND_SPACING_MS", { enumerable: true, get: function () { return connector_js_1.DEFAULT_SEND_SPACING_MS; } });
Object.defineProperty(exports, "MAX_QUEUED", { enumerable: true, get: function () { return connector_js_1.MAX_QUEUED; } });
Object.defineProperty(exports, "MIN_SEND_SPACING_MS", { enumerable: true, get: function () { return connector_js_1.MIN_SEND_SPACING_MS; } });
Object.defineProperty(exports, "SignalConnector", { enumerable: true, get: function () { return connector_js_1.SignalConnector; } });
var endpoint_js_1 = require("./endpoint.js");
Object.defineProperty(exports, "MAX_SOCKET_PATH_BYTES", { enumerable: true, get: function () { return endpoint_js_1.MAX_SOCKET_PATH_BYTES; } });
Object.defineProperty(exports, "isLoopbackLiteral", { enumerable: true, get: function () { return endpoint_js_1.isLoopbackLiteral; } });
Object.defineProperty(exports, "parseSignalEndpoint", { enumerable: true, get: function () { return endpoint_js_1.parseSignalEndpoint; } });
var failures_js_1 = require("./failures.js");
Object.defineProperty(exports, "SEND_UNCONFIRMED", { enumerable: true, get: function () { return failures_js_1.SEND_UNCONFIRMED; } });
Object.defineProperty(exports, "PROOF_REQUIRED", { enumerable: true, get: function () { return failures_js_1.PROOF_REQUIRED; } });
Object.defineProperty(exports, "UNTRUSTED_IDENTITY", { enumerable: true, get: function () { return failures_js_1.UNTRUSTED_IDENTITY; } });
Object.defineProperty(exports, "backoffMs", { enumerable: true, get: function () { return failures_js_1.backoffMs; } });
Object.defineProperty(exports, "interpretSendReply", { enumerable: true, get: function () { return failures_js_1.interpretSendReply; } });
Object.defineProperty(exports, "pollCodeOf", { enumerable: true, get: function () { return failures_js_1.pollCodeOf; } });
var format_js_1 = require("./format.js");
Object.defineProperty(exports, "INBOUND_MAX_CHARS", { enumerable: true, get: function () { return format_js_1.INBOUND_MAX_CHARS; } });
Object.defineProperty(exports, "boundText", { enumerable: true, get: function () { return format_js_1.boundText; } });
Object.defineProperty(exports, "commandOf", { enumerable: true, get: function () { return format_js_1.commandOf; } });
Object.defineProperty(exports, "dropControls", { enumerable: true, get: function () { return format_js_1.dropControls; } });
var ids_js_1 = require("./ids.js");
Object.defineProperty(exports, "isInstanceLabel", { enumerable: true, get: function () { return ids_js_1.isInstanceLabel; } });
Object.defineProperty(exports, "isPhoneNumber", { enumerable: true, get: function () { return ids_js_1.isPhoneNumber; } });
Object.defineProperty(exports, "isSignalTimestamp", { enumerable: true, get: function () { return ids_js_1.isSignalTimestamp; } });
Object.defineProperty(exports, "looksLikePhoneNumber", { enumerable: true, get: function () { return ids_js_1.looksLikePhoneNumber; } });
Object.defineProperty(exports, "messageRawId", { enumerable: true, get: function () { return ids_js_1.messageRawId; } });
Object.defineProperty(exports, "updateRawId", { enumerable: true, get: function () { return ids_js_1.updateRawId; } });
Object.defineProperty(exports, "userRawId", { enumerable: true, get: function () { return ids_js_1.userRawId; } });
Object.defineProperty(exports, "uuidOf", { enumerable: true, get: function () { return ids_js_1.uuidOf; } });
var files_js_1 = require("./files.js");
Object.defineProperty(exports, "MAX_DOWNLOAD_BYTES", { enumerable: true, get: function () { return files_js_1.MAX_DOWNLOAD_BYTES; } });
Object.defineProperty(exports, "attachmentRefOf", { enumerable: true, get: function () { return files_js_1.attachmentRefOf; } });
Object.defineProperty(exports, "parseAttachmentRef", { enumerable: true, get: function () { return files_js_1.parseAttachmentRef; } });
Object.defineProperty(exports, "replyBytesOf", { enumerable: true, get: function () { return files_js_1.replyBytesOf; } });
var lineReader_js_1 = require("./lineReader.js");
Object.defineProperty(exports, "LineReader", { enumerable: true, get: function () { return lineReader_js_1.LineReader; } });
var poller_js_1 = require("./poller.js");
Object.defineProperty(exports, "ACCOUNT_MISMATCH", { enumerable: true, get: function () { return poller_js_1.ACCOUNT_MISMATCH; } });
Object.defineProperty(exports, "MAX_LINE_CHARS", { enumerable: true, get: function () { return poller_js_1.MAX_LINE_CHARS; } });
Object.defineProperty(exports, "MIN_SPACING_MS", { enumerable: true, get: function () { return poller_js_1.MIN_SPACING_MS; } });
Object.defineProperty(exports, "POLL_WAIT_MS", { enumerable: true, get: function () { return poller_js_1.POLL_WAIT_MS; } });
Object.defineProperty(exports, "SignalPollError", { enumerable: true, get: function () { return poller_js_1.SignalPollError; } });
Object.defineProperty(exports, "decodeLines", { enumerable: true, get: function () { return poller_js_1.decodeLines; } });
var sender_js_1 = require("./sender.js");
Object.defineProperty(exports, "MAX_CHUNKS", { enumerable: true, get: function () { return sender_js_1.MAX_CHUNKS; } });
Object.defineProperty(exports, "MAX_TEXT_UNITS", { enumerable: true, get: function () { return sender_js_1.MAX_TEXT_UNITS; } });
Object.defineProperty(exports, "SEND_TIMEOUT_MS", { enumerable: true, get: function () { return sender_js_1.SEND_TIMEOUT_MS; } });
Object.defineProperty(exports, "recipientOf", { enumerable: true, get: function () { return sender_js_1.recipientOf; } });
var socket_js_1 = require("./socket.js");
Object.defineProperty(exports, "SignalSocketTransport", { enumerable: true, get: function () { return socket_js_1.SignalSocketTransport; } });
Object.defineProperty(exports, "connectSignalTransport", { enumerable: true, get: function () { return socket_js_1.connectSignalTransport; } });
var socketSafety_js_1 = require("./socketSafety.js");
Object.defineProperty(exports, "isSafeAncestor", { enumerable: true, get: function () { return socketSafety_js_1.isSafeAncestor; } });
Object.defineProperty(exports, "isSafeUnixSocket", { enumerable: true, get: function () { return socketSafety_js_1.isSafeUnixSocket; } });
Object.defineProperty(exports, "isTrustedEntry", { enumerable: true, get: function () { return socketSafety_js_1.isTrustedEntry; } });
var transport_js_1 = require("./transport.js");
Object.defineProperty(exports, "isSignalTransport", { enumerable: true, get: function () { return transport_js_1.isSignalTransport; } });
var updates_js_1 = require("./updates.js");
Object.defineProperty(exports, "BATCH_KIND", { enumerable: true, get: function () { return updates_js_1.BATCH_KIND; } });
Object.defineProperty(exports, "MAX_NOTIFICATIONS", { enumerable: true, get: function () { return updates_js_1.MAX_NOTIFICATIONS; } });
Object.defineProperty(exports, "daemonAccountOf", { enumerable: true, get: function () { return updates_js_1.daemonAccountOf; } });
Object.defineProperty(exports, "parseNotification", { enumerable: true, get: function () { return updates_js_1.parseNotification; } });
Object.defineProperty(exports, "parseSignalBody", { enumerable: true, get: function () { return updates_js_1.parseSignalBody; } });
Object.defineProperty(exports, "readNotification", { enumerable: true, get: function () { return updates_js_1.readNotification; } });
