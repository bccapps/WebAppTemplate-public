"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.stripQuotedReply = exports.boundMailText = exports.INBOUND_MAX_CHARS = exports.classifySend = exports.mailRawId = exports.HmacLinkSigner = exports.mintMessageId = exports.mailboxOf = exports.isOwnMessageId = exports.emailKeys = exports.bareMessageId = exports.HKDF_LABEL_EMAIL_MESSAGE_IDS = exports.HKDF_LABEL_EMAIL_LINKS = exports.sanitizeHtml = exports.htmlToText = exports.escapeHtml = exports.mailOfBody = exports.HmacInboundAdapter = exports.EmailConnector = void 0;
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
var connector_js_1 = require("./connector.js");
Object.defineProperty(exports, "EmailConnector", { enumerable: true, get: function () { return connector_js_1.EmailConnector; } });
var generic_js_1 = require("./generic.js");
Object.defineProperty(exports, "HmacInboundAdapter", { enumerable: true, get: function () { return generic_js_1.HmacInboundAdapter; } });
Object.defineProperty(exports, "mailOfBody", { enumerable: true, get: function () { return generic_js_1.mailOfBody; } });
var html_js_1 = require("./html.js");
Object.defineProperty(exports, "escapeHtml", { enumerable: true, get: function () { return html_js_1.escapeHtml; } });
Object.defineProperty(exports, "htmlToText", { enumerable: true, get: function () { return html_js_1.htmlToText; } });
Object.defineProperty(exports, "sanitizeHtml", { enumerable: true, get: function () { return html_js_1.sanitizeHtml; } });
var ids_js_1 = require("./ids.js");
Object.defineProperty(exports, "HKDF_LABEL_EMAIL_LINKS", { enumerable: true, get: function () { return ids_js_1.HKDF_LABEL_EMAIL_LINKS; } });
Object.defineProperty(exports, "HKDF_LABEL_EMAIL_MESSAGE_IDS", { enumerable: true, get: function () { return ids_js_1.HKDF_LABEL_EMAIL_MESSAGE_IDS; } });
Object.defineProperty(exports, "bareMessageId", { enumerable: true, get: function () { return ids_js_1.bareMessageId; } });
Object.defineProperty(exports, "emailKeys", { enumerable: true, get: function () { return ids_js_1.emailKeys; } });
Object.defineProperty(exports, "isOwnMessageId", { enumerable: true, get: function () { return ids_js_1.isOwnMessageId; } });
Object.defineProperty(exports, "mailboxOf", { enumerable: true, get: function () { return ids_js_1.mailboxOf; } });
Object.defineProperty(exports, "mintMessageId", { enumerable: true, get: function () { return ids_js_1.mintMessageId; } });
var links_js_1 = require("./links.js");
Object.defineProperty(exports, "HmacLinkSigner", { enumerable: true, get: function () { return links_js_1.HmacLinkSigner; } });
var inbound_js_1 = require("./inbound.js");
Object.defineProperty(exports, "mailRawId", { enumerable: true, get: function () { return inbound_js_1.mailRawId; } });
var outbound_js_1 = require("./outbound.js");
Object.defineProperty(exports, "classifySend", { enumerable: true, get: function () { return outbound_js_1.classifySend; } });
var reply_js_1 = require("./reply.js");
Object.defineProperty(exports, "INBOUND_MAX_CHARS", { enumerable: true, get: function () { return reply_js_1.INBOUND_MAX_CHARS; } });
Object.defineProperty(exports, "boundMailText", { enumerable: true, get: function () { return reply_js_1.boundMailText; } });
Object.defineProperty(exports, "stripQuotedReply", { enumerable: true, get: function () { return reply_js_1.stripQuotedReply; } });
