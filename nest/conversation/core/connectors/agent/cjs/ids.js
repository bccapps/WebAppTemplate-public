"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AGENT_ID_SHAPE = exports.MESSAGE_ID_SHAPE = void 0;
Object.defineProperty(exports, "inboundMessageRawId", { enumerable: true, get: function () { return inboundMessageRawId; } });
Object.defineProperty(exports, "sentMessageRawId", { enumerable: true, get: function () { return sentMessageRawId; } });
Object.defineProperty(exports, "outboundMessageRawId", { enumerable: true, get: function () { return outboundMessageRawId; } });
Object.defineProperty(exports, "senderRawId", { enumerable: true, get: function () { return senderRawId; } });
Object.defineProperty(exports, "agentUpdateRef", { enumerable: true, get: function () { return agentUpdateRef; } });
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// The raw channel ids this connector hands to `ParseContext.refOf`, and the shapes of the ids a peer chooses. The host
// REPLAYS these conventions (docs/connectors.md §2, « replyToRef se résout, ne se copie pas »): for each message it sent it
// computes `refOf(sentMessageRawId(peer, <ref in ExecuteOutcome.sent>))` and compares it with an inbound `replyToRef`.
// Direction is part of the id: a message the peer wrote and one we sent never share a ref, whatever id the peer picks.
const node_crypto_1 = require("node:crypto");
/** The ids a peer picks for its messages and its agents: visible ASCII, no blanks, bounded. */
exports.MESSAGE_ID_SHAPE = /^[A-Za-z0-9._:@-]{1,128}$/;
exports.AGENT_ID_SHAPE = /^[A-Za-z0-9._:@-]{1,64}$/;
/** Raw id of a message the PEER wrote (`messageRef`). */
function inboundMessageRawId(peerId, messageId) {
    return `agent-in:${peerId}:${messageId}`;
}
/** Raw id of a message WE sent to the peer: `deliveryId` is what `ExecuteOutcome.sent` holds (the wire id, `refOf(outboundMessageRawId(...))`) and what the peer's `inReplyTo` echoes. */
function sentMessageRawId(peerId, deliveryId) {
    return `agent-out:${peerId}:${deliveryId}`;
}
/**
 * Raw id of the message id WE put on the wire for a delivery: the host's `refOf` of it (a keyed hash, `r1:…`) is the `messageId` and
 * the `Idempotency-Key` the peer sees, and the id it echoes in `inReplyTo`. The delivery key itself (`t:<ticket>`) never leaves the host.
 */
function outboundMessageRawId(peerId, deliveryKey) {
    return `agent-wire:${peerId}:${deliveryKey}`;
}
/** Raw id of the sender: one agent of one peer (a peer cannot speak in another peer's namespace). */
function senderRawId(peerId, agentId) {
    return `agent-sender:${peerId}:${agentId}`;
}
/** The dedupe key of a message: `agent:<instance>:<hash of peer and message id>` (22 base64url characters of SHA-256; never the id itself). */
function agentUpdateRef(instance, peerId, messageId) {
    const digest = (0, node_crypto_1.createHash)('sha256').update(`${peerId}\n${messageId}`, 'utf8').digest('base64url').slice(0, 22);
    return `agent:${instance}:${digest}`;
}
