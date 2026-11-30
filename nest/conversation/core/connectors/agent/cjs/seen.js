"use strict";
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// A small per-connector memory of the (peer, message id) pairs heard lately: a signed call stays replayable for the whole
// replay window, and the host's own dedupe memory may be shorter than that or full. Bounded in time (entries expire) and in
// size (at most `SEEN_PER_PEER_MAX` per peer: the oldest of THAT peer gives way, so one noisy peer never evicts another's).
// Memory: at most `SEEN_PER_PEER_MAX` entries of about 200 bytes for each peer that spoke, never more.
Object.defineProperty(exports, "__esModule", { value: true });
exports.SeenCache = exports.SEEN_PER_PEER_MAX = void 0;
/** Entries kept per peer (a peer sending more than this inside the memory time is for the host's quota to stop). */
exports.SEEN_PER_PEER_MAX = 1024;
class SeenCache {
    #ttlMs;
    #byPeer = new Map();
    constructor(ttlMs) {
        this.#ttlMs = ttlMs;
    }
    /** True when this message of this peer was already recorded and has not expired; otherwise records it and says false. */
    seen(peerId, messageId, now) {
        const ids = this.#idsOf(peerId);
        const expiry = ids.get(messageId);
        if (expiry !== undefined && expiry > now)
            return true;
        ids.delete(messageId);
        for (const [id, until] of ids) {
            if (until > now && ids.size < exports.SEEN_PER_PEER_MAX)
                break;
            ids.delete(id);
        }
        ids.set(messageId, now + this.#ttlMs);
        return false;
    }
    #idsOf(peerId) {
        const known = this.#byPeer.get(peerId);
        if (known !== undefined)
            return known;
        const created = new Map();
        this.#byPeer.set(peerId, created);
        return created;
    }
}
Object.defineProperty(exports, "SeenCache", { enumerable: true, get: function () { return SeenCache; } });
