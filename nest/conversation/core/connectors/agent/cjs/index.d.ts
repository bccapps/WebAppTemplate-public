/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
export { AgentConnector } from './connector.js';
export type { AgentConnectorOptions, AgentGuardOptions } from './connector.js';
export { DEFAULT_MAX_REQUEST_BYTES, DEFAULT_MAX_TEXT_CHARS, MAX_TEXT_CHARS_LIMIT, MESSAGE_SCHEMA, buildAgentMessage, cleanText, readAgentMessage, } from './envelope.js';
export type { AgentMessage, EnvelopeAttachment, ReadMessage, ReadResult, SpeakingAs } from './envelope.js';
export { AGENT_ID_SHAPE, MESSAGE_ID_SHAPE, agentUpdateRef, inboundMessageRawId, outboundMessageRawId, senderRawId, sentMessageRawId } from './ids.js';
export { senderLabelOf } from './label.js';
export { PEER_ID_SHAPE, staticPeerDirectory, usablePeer } from './peers.js';
export { SEEN_PER_PEER_MAX } from './seen.js';
export type { AgentPeer, AgentPeerDirectory } from './peers.js';
export { DEFAULT_REPLAY_WINDOW_MS, HEADER_IDEMPOTENCY, HEADER_PEER, HEADER_SIGNATURE, HEADER_TIMESTAMP, MAX_PEER_KEYS, MAX_REPLAY_WINDOW_MS, SIGNATURE_DOMAIN, SIGNATURE_SCHEME, generateAgentKeyPair, isPublicKeyHex, publicKeyHexFromSpki, publicKeyHexOf, signAgentRequest, signedMessage, signingKeyFromPkcs8, verifyAgentSignature, } from './signature.js';
export type { SignatureCheck, SignatureRefusal, SignatureVerdict, SignedHeaders } from './signature.js';
