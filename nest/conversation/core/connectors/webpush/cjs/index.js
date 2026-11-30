"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.vapidJwt = exports.vapidAuthorization = exports.VapidError = exports.VAPID_TOKEN_SECONDS = exports.webPushAddress = exports.parseWebPushAddress = exports.notificationOf = exports.TITLE_MAX_CHARS = exports.BODY_MAX_CHARS = exports.webPushTopicKey = exports.topicOf = exports.tagOf = exports.HKDF_LABEL_WEBPUSH_TOPIC = exports.PushHealth = exports.classifyPush = exports.pushHostPatterns = exports.allowedPushEndpoint = exports.DEFAULT_PUSH_HOSTS = exports.encryptWebPush = exports.RECORD_SIZE = exports.MAX_PLAINTEXT_BYTES = exports.MAX_BODY_BYTES = exports.HEADER_BYTES = exports.EncryptionError = exports.encodeBase64url = exports.decodeBase64url = exports.WebPushConnector = void 0;
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
var connector_js_1 = require("./connector.js");
Object.defineProperty(exports, "WebPushConnector", { enumerable: true, get: function () { return connector_js_1.WebPushConnector; } });
var base64url_js_1 = require("./base64url.js");
Object.defineProperty(exports, "decodeBase64url", { enumerable: true, get: function () { return base64url_js_1.decodeBase64url; } });
Object.defineProperty(exports, "encodeBase64url", { enumerable: true, get: function () { return base64url_js_1.encodeBase64url; } });
var ece_js_1 = require("./ece.js");
Object.defineProperty(exports, "EncryptionError", { enumerable: true, get: function () { return ece_js_1.EncryptionError; } });
Object.defineProperty(exports, "HEADER_BYTES", { enumerable: true, get: function () { return ece_js_1.HEADER_BYTES; } });
Object.defineProperty(exports, "MAX_BODY_BYTES", { enumerable: true, get: function () { return ece_js_1.MAX_BODY_BYTES; } });
Object.defineProperty(exports, "MAX_PLAINTEXT_BYTES", { enumerable: true, get: function () { return ece_js_1.MAX_PLAINTEXT_BYTES; } });
Object.defineProperty(exports, "RECORD_SIZE", { enumerable: true, get: function () { return ece_js_1.RECORD_SIZE; } });
Object.defineProperty(exports, "encryptWebPush", { enumerable: true, get: function () { return ece_js_1.encryptWebPush; } });
var hosts_js_1 = require("./hosts.js");
Object.defineProperty(exports, "DEFAULT_PUSH_HOSTS", { enumerable: true, get: function () { return hosts_js_1.DEFAULT_PUSH_HOSTS; } });
Object.defineProperty(exports, "allowedPushEndpoint", { enumerable: true, get: function () { return hosts_js_1.allowedPushEndpoint; } });
Object.defineProperty(exports, "pushHostPatterns", { enumerable: true, get: function () { return hosts_js_1.pushHostPatterns; } });
var classify_js_1 = require("./classify.js");
Object.defineProperty(exports, "classifyPush", { enumerable: true, get: function () { return classify_js_1.classifyPush; } });
var health_js_1 = require("./health.js");
Object.defineProperty(exports, "PushHealth", { enumerable: true, get: function () { return health_js_1.PushHealth; } });
var keys_js_1 = require("./keys.js");
Object.defineProperty(exports, "HKDF_LABEL_WEBPUSH_TOPIC", { enumerable: true, get: function () { return keys_js_1.HKDF_LABEL_WEBPUSH_TOPIC; } });
Object.defineProperty(exports, "tagOf", { enumerable: true, get: function () { return keys_js_1.tagOf; } });
Object.defineProperty(exports, "topicOf", { enumerable: true, get: function () { return keys_js_1.topicOf; } });
Object.defineProperty(exports, "webPushTopicKey", { enumerable: true, get: function () { return keys_js_1.webPushTopicKey; } });
var payload_js_1 = require("./payload.js");
Object.defineProperty(exports, "BODY_MAX_CHARS", { enumerable: true, get: function () { return payload_js_1.BODY_MAX_CHARS; } });
Object.defineProperty(exports, "TITLE_MAX_CHARS", { enumerable: true, get: function () { return payload_js_1.TITLE_MAX_CHARS; } });
Object.defineProperty(exports, "notificationOf", { enumerable: true, get: function () { return payload_js_1.notificationOf; } });
var subscription_js_1 = require("./subscription.js");
Object.defineProperty(exports, "parseWebPushAddress", { enumerable: true, get: function () { return subscription_js_1.parseWebPushAddress; } });
Object.defineProperty(exports, "webPushAddress", { enumerable: true, get: function () { return subscription_js_1.webPushAddress; } });
var vapid_js_1 = require("./vapid.js");
Object.defineProperty(exports, "VAPID_TOKEN_SECONDS", { enumerable: true, get: function () { return vapid_js_1.VAPID_TOKEN_SECONDS; } });
Object.defineProperty(exports, "VapidError", { enumerable: true, get: function () { return vapid_js_1.VapidError; } });
Object.defineProperty(exports, "vapidAuthorization", { enumerable: true, get: function () { return vapid_js_1.vapidAuthorization; } });
Object.defineProperty(exports, "vapidJwt", { enumerable: true, get: function () { return vapid_js_1.vapidJwt; } });
