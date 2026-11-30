"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.verifyAgentSignature = exports.signingKeyFromPkcs8 = exports.signedMessage = exports.signAgentRequest = exports.publicKeyHexOf = exports.publicKeyHexFromSpki = exports.isPublicKeyHex = exports.generateAgentKeyPair = exports.SIGNATURE_SCHEME = exports.SIGNATURE_DOMAIN = exports.MAX_REPLAY_WINDOW_MS = exports.MAX_PEER_KEYS = exports.HEADER_TIMESTAMP = exports.HEADER_SIGNATURE = exports.HEADER_PEER = exports.HEADER_IDEMPOTENCY = exports.DEFAULT_REPLAY_WINDOW_MS = exports.SEEN_PER_PEER_MAX = exports.usablePeer = exports.staticPeerDirectory = exports.PEER_ID_SHAPE = exports.senderLabelOf = exports.sentMessageRawId = exports.senderRawId = exports.outboundMessageRawId = exports.inboundMessageRawId = exports.agentUpdateRef = exports.MESSAGE_ID_SHAPE = exports.AGENT_ID_SHAPE = exports.readAgentMessage = exports.cleanText = exports.buildAgentMessage = exports.MESSAGE_SCHEMA = exports.MAX_TEXT_CHARS_LIMIT = exports.DEFAULT_MAX_TEXT_CHARS = exports.DEFAULT_MAX_REQUEST_BYTES = exports.AgentConnector = void 0;
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
var connector_js_1 = require("./connector.js");
Object.defineProperty(exports, "AgentConnector", { enumerable: true, get: function () { return connector_js_1.AgentConnector; } });
var envelope_js_1 = require("./envelope.js");
Object.defineProperty(exports, "DEFAULT_MAX_REQUEST_BYTES", { enumerable: true, get: function () { return envelope_js_1.DEFAULT_MAX_REQUEST_BYTES; } });
Object.defineProperty(exports, "DEFAULT_MAX_TEXT_CHARS", { enumerable: true, get: function () { return envelope_js_1.DEFAULT_MAX_TEXT_CHARS; } });
Object.defineProperty(exports, "MAX_TEXT_CHARS_LIMIT", { enumerable: true, get: function () { return envelope_js_1.MAX_TEXT_CHARS_LIMIT; } });
Object.defineProperty(exports, "MESSAGE_SCHEMA", { enumerable: true, get: function () { return envelope_js_1.MESSAGE_SCHEMA; } });
Object.defineProperty(exports, "buildAgentMessage", { enumerable: true, get: function () { return envelope_js_1.buildAgentMessage; } });
Object.defineProperty(exports, "cleanText", { enumerable: true, get: function () { return envelope_js_1.cleanText; } });
Object.defineProperty(exports, "readAgentMessage", { enumerable: true, get: function () { return envelope_js_1.readAgentMessage; } });
var ids_js_1 = require("./ids.js");
Object.defineProperty(exports, "AGENT_ID_SHAPE", { enumerable: true, get: function () { return ids_js_1.AGENT_ID_SHAPE; } });
Object.defineProperty(exports, "MESSAGE_ID_SHAPE", { enumerable: true, get: function () { return ids_js_1.MESSAGE_ID_SHAPE; } });
Object.defineProperty(exports, "agentUpdateRef", { enumerable: true, get: function () { return ids_js_1.agentUpdateRef; } });
Object.defineProperty(exports, "inboundMessageRawId", { enumerable: true, get: function () { return ids_js_1.inboundMessageRawId; } });
Object.defineProperty(exports, "outboundMessageRawId", { enumerable: true, get: function () { return ids_js_1.outboundMessageRawId; } });
Object.defineProperty(exports, "senderRawId", { enumerable: true, get: function () { return ids_js_1.senderRawId; } });
Object.defineProperty(exports, "sentMessageRawId", { enumerable: true, get: function () { return ids_js_1.sentMessageRawId; } });
var label_js_1 = require("./label.js");
Object.defineProperty(exports, "senderLabelOf", { enumerable: true, get: function () { return label_js_1.senderLabelOf; } });
var peers_js_1 = require("./peers.js");
Object.defineProperty(exports, "PEER_ID_SHAPE", { enumerable: true, get: function () { return peers_js_1.PEER_ID_SHAPE; } });
Object.defineProperty(exports, "staticPeerDirectory", { enumerable: true, get: function () { return peers_js_1.staticPeerDirectory; } });
Object.defineProperty(exports, "usablePeer", { enumerable: true, get: function () { return peers_js_1.usablePeer; } });
var seen_js_1 = require("./seen.js");
Object.defineProperty(exports, "SEEN_PER_PEER_MAX", { enumerable: true, get: function () { return seen_js_1.SEEN_PER_PEER_MAX; } });
var signature_js_1 = require("./signature.js");
Object.defineProperty(exports, "DEFAULT_REPLAY_WINDOW_MS", { enumerable: true, get: function () { return signature_js_1.DEFAULT_REPLAY_WINDOW_MS; } });
Object.defineProperty(exports, "HEADER_IDEMPOTENCY", { enumerable: true, get: function () { return signature_js_1.HEADER_IDEMPOTENCY; } });
Object.defineProperty(exports, "HEADER_PEER", { enumerable: true, get: function () { return signature_js_1.HEADER_PEER; } });
Object.defineProperty(exports, "HEADER_SIGNATURE", { enumerable: true, get: function () { return signature_js_1.HEADER_SIGNATURE; } });
Object.defineProperty(exports, "HEADER_TIMESTAMP", { enumerable: true, get: function () { return signature_js_1.HEADER_TIMESTAMP; } });
Object.defineProperty(exports, "MAX_PEER_KEYS", { enumerable: true, get: function () { return signature_js_1.MAX_PEER_KEYS; } });
Object.defineProperty(exports, "MAX_REPLAY_WINDOW_MS", { enumerable: true, get: function () { return signature_js_1.MAX_REPLAY_WINDOW_MS; } });
Object.defineProperty(exports, "SIGNATURE_DOMAIN", { enumerable: true, get: function () { return signature_js_1.SIGNATURE_DOMAIN; } });
Object.defineProperty(exports, "SIGNATURE_SCHEME", { enumerable: true, get: function () { return signature_js_1.SIGNATURE_SCHEME; } });
Object.defineProperty(exports, "generateAgentKeyPair", { enumerable: true, get: function () { return signature_js_1.generateAgentKeyPair; } });
Object.defineProperty(exports, "isPublicKeyHex", { enumerable: true, get: function () { return signature_js_1.isPublicKeyHex; } });
Object.defineProperty(exports, "publicKeyHexFromSpki", { enumerable: true, get: function () { return signature_js_1.publicKeyHexFromSpki; } });
Object.defineProperty(exports, "publicKeyHexOf", { enumerable: true, get: function () { return signature_js_1.publicKeyHexOf; } });
Object.defineProperty(exports, "signAgentRequest", { enumerable: true, get: function () { return signature_js_1.signAgentRequest; } });
Object.defineProperty(exports, "signedMessage", { enumerable: true, get: function () { return signature_js_1.signedMessage; } });
Object.defineProperty(exports, "signingKeyFromPkcs8", { enumerable: true, get: function () { return signature_js_1.signingKeyFromPkcs8; } });
Object.defineProperty(exports, "verifyAgentSignature", { enumerable: true, get: function () { return signature_js_1.verifyAgentSignature; } });
