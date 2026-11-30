/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/** Entries kept per peer (a peer sending more than this inside the memory time is for the host's quota to stop). */
export declare const SEEN_PER_PEER_MAX = 1024;
export declare class SeenCache {
    #private;
    constructor(ttlMs: number);
    /** True when this message of this peer was already recorded and has not expired; otherwise records it and says false. */
    seen(peerId: string, messageId: string, now: number): boolean;
}
