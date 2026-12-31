"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.INBOUND_MAX_CHARS = exports.parseOneEvent = exports.parseMatrixBody = exports.SYNC_TIMEOUT_MS = exports.MatrixPollError = exports.MIN_SPACING_MS = exports.MAX_JOINS_PER_POLL = exports.syncFilter = exports.nextBatchOf = exports.joinedRooms = exports.invitesOf = exports.SYNC_TIMELINE_LIMITS = exports.SYNC_FILTER = exports.BATCH_KIND = exports.isClosedAccess = exports.inviteDecision = exports.directOf = exports.activeMembers = exports.UNREADABLE_TTL_MS = exports.textContent = exports.fitted = exports.editContent = exports.MAX_CONTENT_BYTES = exports.sanitizeMatrixHtml = exports.neutraliseRoomPing = exports.isAllowedHref = exports.htmlToPlain = exports.escapeHtml = exports.decodeEntities = exports.txnIdOf = exports.serverOf = exports.sameUser = exports.isUserId = exports.isRoomId = exports.isEventId = exports.instanceOfUser = exports.eventRawId = exports.contentDigest = exports.pollCodeOf = exports.failureResult = exports.backoffMs = exports.parseAttachmentRef = exports.mediaOf = exports.attachmentRefOf = exports.MAX_DOWNLOAD_BYTES = exports.outcomeOf = exports.isAccessToken = exports.homeserverBase = exports.MatrixConnector = exports.MAX_QUEUED_PER_ROOM = void 0;
exports.stripReplyFallback = exports.commandOf = exports.boundText = void 0;
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
var connector_js_1 = require("./connector.js");
Object.defineProperty(exports, "MAX_QUEUED_PER_ROOM", { enumerable: true, get: function () { return connector_js_1.MAX_QUEUED_PER_ROOM; } });
Object.defineProperty(exports, "MatrixConnector", { enumerable: true, get: function () { return connector_js_1.MatrixConnector; } });
Object.defineProperty(exports, "homeserverBase", { enumerable: true, get: function () { return connector_js_1.homeserverBase; } });
var api_js_1 = require("./api.js");
Object.defineProperty(exports, "isAccessToken", { enumerable: true, get: function () { return api_js_1.isAccessToken; } });
Object.defineProperty(exports, "outcomeOf", { enumerable: true, get: function () { return api_js_1.outcomeOf; } });
var files_js_1 = require("./files.js");
Object.defineProperty(exports, "MAX_DOWNLOAD_BYTES", { enumerable: true, get: function () { return files_js_1.MAX_DOWNLOAD_BYTES; } });
Object.defineProperty(exports, "attachmentRefOf", { enumerable: true, get: function () { return files_js_1.attachmentRefOf; } });
Object.defineProperty(exports, "mediaOf", { enumerable: true, get: function () { return files_js_1.mediaOf; } });
Object.defineProperty(exports, "parseAttachmentRef", { enumerable: true, get: function () { return files_js_1.parseAttachmentRef; } });
var failures_js_1 = require("./failures.js");
Object.defineProperty(exports, "backoffMs", { enumerable: true, get: function () { return failures_js_1.backoffMs; } });
Object.defineProperty(exports, "failureResult", { enumerable: true, get: function () { return failures_js_1.failureResult; } });
Object.defineProperty(exports, "pollCodeOf", { enumerable: true, get: function () { return failures_js_1.pollCodeOf; } });
var ids_js_1 = require("./ids.js");
Object.defineProperty(exports, "contentDigest", { enumerable: true, get: function () { return ids_js_1.contentDigest; } });
Object.defineProperty(exports, "eventRawId", { enumerable: true, get: function () { return ids_js_1.eventRawId; } });
Object.defineProperty(exports, "instanceOfUser", { enumerable: true, get: function () { return ids_js_1.instanceOfUser; } });
Object.defineProperty(exports, "isEventId", { enumerable: true, get: function () { return ids_js_1.isEventId; } });
Object.defineProperty(exports, "isRoomId", { enumerable: true, get: function () { return ids_js_1.isRoomId; } });
Object.defineProperty(exports, "isUserId", { enumerable: true, get: function () { return ids_js_1.isUserId; } });
Object.defineProperty(exports, "sameUser", { enumerable: true, get: function () { return ids_js_1.sameUser; } });
Object.defineProperty(exports, "serverOf", { enumerable: true, get: function () { return ids_js_1.serverOf; } });
Object.defineProperty(exports, "txnIdOf", { enumerable: true, get: function () { return ids_js_1.txnIdOf; } });
var html_js_1 = require("./html.js");
Object.defineProperty(exports, "decodeEntities", { enumerable: true, get: function () { return html_js_1.decodeEntities; } });
Object.defineProperty(exports, "escapeHtml", { enumerable: true, get: function () { return html_js_1.escapeHtml; } });
Object.defineProperty(exports, "htmlToPlain", { enumerable: true, get: function () { return html_js_1.htmlToPlain; } });
Object.defineProperty(exports, "isAllowedHref", { enumerable: true, get: function () { return html_js_1.isAllowedHref; } });
Object.defineProperty(exports, "neutraliseRoomPing", { enumerable: true, get: function () { return html_js_1.neutraliseRoomPing; } });
Object.defineProperty(exports, "sanitizeMatrixHtml", { enumerable: true, get: function () { return html_js_1.sanitizeMatrixHtml; } });
var content_js_1 = require("./content.js");
Object.defineProperty(exports, "MAX_CONTENT_BYTES", { enumerable: true, get: function () { return content_js_1.MAX_CONTENT_BYTES; } });
Object.defineProperty(exports, "editContent", { enumerable: true, get: function () { return content_js_1.editContent; } });
Object.defineProperty(exports, "fitted", { enumerable: true, get: function () { return content_js_1.fitted; } });
Object.defineProperty(exports, "textContent", { enumerable: true, get: function () { return content_js_1.textContent; } });
var rooms_js_1 = require("./rooms.js");
Object.defineProperty(exports, "UNREADABLE_TTL_MS", { enumerable: true, get: function () { return rooms_js_1.UNREADABLE_TTL_MS; } });
Object.defineProperty(exports, "activeMembers", { enumerable: true, get: function () { return rooms_js_1.activeMembers; } });
Object.defineProperty(exports, "directOf", { enumerable: true, get: function () { return rooms_js_1.directOf; } });
Object.defineProperty(exports, "inviteDecision", { enumerable: true, get: function () { return rooms_js_1.inviteDecision; } });
Object.defineProperty(exports, "isClosedAccess", { enumerable: true, get: function () { return rooms_js_1.isClosedAccess; } });
var syncBody_js_1 = require("./syncBody.js");
Object.defineProperty(exports, "BATCH_KIND", { enumerable: true, get: function () { return syncBody_js_1.BATCH_KIND; } });
Object.defineProperty(exports, "SYNC_FILTER", { enumerable: true, get: function () { return syncBody_js_1.SYNC_FILTER; } });
Object.defineProperty(exports, "SYNC_TIMELINE_LIMITS", { enumerable: true, get: function () { return syncBody_js_1.SYNC_TIMELINE_LIMITS; } });
Object.defineProperty(exports, "invitesOf", { enumerable: true, get: function () { return syncBody_js_1.invitesOf; } });
Object.defineProperty(exports, "joinedRooms", { enumerable: true, get: function () { return syncBody_js_1.joinedRooms; } });
Object.defineProperty(exports, "nextBatchOf", { enumerable: true, get: function () { return syncBody_js_1.nextBatchOf; } });
Object.defineProperty(exports, "syncFilter", { enumerable: true, get: function () { return syncBody_js_1.syncFilter; } });
var syncer_js_1 = require("./syncer.js");
Object.defineProperty(exports, "MAX_JOINS_PER_POLL", { enumerable: true, get: function () { return syncer_js_1.MAX_JOINS_PER_POLL; } });
Object.defineProperty(exports, "MIN_SPACING_MS", { enumerable: true, get: function () { return syncer_js_1.MIN_SPACING_MS; } });
Object.defineProperty(exports, "MatrixPollError", { enumerable: true, get: function () { return syncer_js_1.MatrixPollError; } });
Object.defineProperty(exports, "SYNC_TIMEOUT_MS", { enumerable: true, get: function () { return syncer_js_1.SYNC_TIMEOUT_MS; } });
var events_js_1 = require("./events.js");
Object.defineProperty(exports, "parseMatrixBody", { enumerable: true, get: function () { return events_js_1.parseMatrixBody; } });
Object.defineProperty(exports, "parseOneEvent", { enumerable: true, get: function () { return events_js_1.parseOneEvent; } });
var text_js_1 = require("./text.js");
Object.defineProperty(exports, "INBOUND_MAX_CHARS", { enumerable: true, get: function () { return text_js_1.INBOUND_MAX_CHARS; } });
Object.defineProperty(exports, "boundText", { enumerable: true, get: function () { return text_js_1.boundText; } });
Object.defineProperty(exports, "commandOf", { enumerable: true, get: function () { return text_js_1.commandOf; } });
Object.defineProperty(exports, "stripReplyFallback", { enumerable: true, get: function () { return text_js_1.stripReplyFallback; } });
