"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ChannelRefHasher = void 0;
Object.defineProperty(exports, "isChannelKind", { enumerable: true, get: function () { return isChannelKind; } });
Object.defineProperty(exports, "namespacedUpdateRef", { enumerable: true, get: function () { return namespacedUpdateRef; } });
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// Keyed channel references (contract: `ChannelIdentity.ref` / `InboundSender.ref` are a KEYED hash computed by the host,
// never the raw channel id nor a plain hash, which a known chat id, address or number would reverse). The key is
// injected by the host and stays there; the same key gives the same ref, so the host's `(channel, ref)` uniqueness holds.
const node_crypto_1 = require("node:crypto");
const REF_PREFIX = 'r1:';
const CHANNEL = /^[a-z][a-z0-9_-]{0,31}$/;
/** True for a channel kind (`telegram`, `a2a`): lower case, no `:` (it is a field of the audience and of the `updateRef`), 32 characters at most. */
function isChannelKind(channel) {
    return CHANNEL.test(channel);
}
/** HMAC-SHA256 refs of raw channel ids, per channel (the channel is part of the input: one id on two channels differs). */
class ChannelRefHasher {
    #key;
    constructor(key) {
        if (key.length < 32)
            throw new Error('ChannelRefHasher: the key is 32 bytes or more');
        this.#key = key;
    }
    /** `r1:` + 43 base64url characters (256 bits): within the contract's 256 bytes, never reversible without the key. */
    ref(channel, rawId) {
        if (!CHANNEL.test(channel))
            throw new Error('ChannelRefHasher: invalid channel kind');
        const input = `vcc.ref.v1|${channel.length}:${channel}|${rawId.length}:${rawId}`;
        return `${REF_PREFIX}${(0, node_crypto_1.createHmac)('sha256', this.#key).update(input, 'utf8').digest('base64url')}`;
    }
    /** The `refOf` of a `ParseContext` for one channel. */
    forChannel(channel) {
        return (rawId) => this.ref(channel, rawId);
    }
}
Object.defineProperty(exports, "ChannelRefHasher", { enumerable: true, get: function () { return ChannelRefHasher; } });
/**
 * An `updateRef` namespaced by channel and instance (`telegram:bot42:1001`): two bots' `update_id` never collide in the
 * core's dedupe memory. The native id is a counter or an event id of the channel, never a content.
 */
function namespacedUpdateRef(channel, instance, nativeId) {
    return `${channel}:${instance}:${String(nativeId)}`;
}
