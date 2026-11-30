"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.verifyWebhookSignature = exports.signWebhook = exports.generateWebhookSecret = exports.WEBHOOK_SECRET_PREFIX = exports.SIGNATURE_VERSION = exports.MIN_SECRET_CHARS = exports.HEADER_TIMESTAMP = exports.HEADER_SIGNATURE = exports.HEADER_IDEMPOTENCY = exports.buildEnvelope = exports.ENVELOPE_SCHEMA = exports.WebhookConnector = void 0;
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
var connector_js_1 = require("./connector.js");
Object.defineProperty(exports, "WebhookConnector", { enumerable: true, get: function () { return connector_js_1.WebhookConnector; } });
var envelope_js_1 = require("./envelope.js");
Object.defineProperty(exports, "ENVELOPE_SCHEMA", { enumerable: true, get: function () { return envelope_js_1.ENVELOPE_SCHEMA; } });
Object.defineProperty(exports, "buildEnvelope", { enumerable: true, get: function () { return envelope_js_1.buildEnvelope; } });
var signature_js_1 = require("./signature.js");
Object.defineProperty(exports, "HEADER_IDEMPOTENCY", { enumerable: true, get: function () { return signature_js_1.HEADER_IDEMPOTENCY; } });
Object.defineProperty(exports, "HEADER_SIGNATURE", { enumerable: true, get: function () { return signature_js_1.HEADER_SIGNATURE; } });
Object.defineProperty(exports, "HEADER_TIMESTAMP", { enumerable: true, get: function () { return signature_js_1.HEADER_TIMESTAMP; } });
Object.defineProperty(exports, "MIN_SECRET_CHARS", { enumerable: true, get: function () { return signature_js_1.MIN_SECRET_CHARS; } });
Object.defineProperty(exports, "SIGNATURE_VERSION", { enumerable: true, get: function () { return signature_js_1.SIGNATURE_VERSION; } });
Object.defineProperty(exports, "WEBHOOK_SECRET_PREFIX", { enumerable: true, get: function () { return signature_js_1.WEBHOOK_SECRET_PREFIX; } });
Object.defineProperty(exports, "generateWebhookSecret", { enumerable: true, get: function () { return signature_js_1.generateWebhookSecret; } });
Object.defineProperty(exports, "signWebhook", { enumerable: true, get: function () { return signature_js_1.signWebhook; } });
Object.defineProperty(exports, "verifyWebhookSignature", { enumerable: true, get: function () { return signature_js_1.verifyWebhookSignature; } });
