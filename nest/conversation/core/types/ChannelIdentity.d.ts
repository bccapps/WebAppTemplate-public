/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { Assurance } from "./Assurance";
/**
 * A participant as seen on one channel.
 */
export type ChannelIdentity = {
    /**
     * Channel kind (`inapp`, `telegram`, `email`, `a2a`…): a string of the host.
     */
    channel: string;
    /**
     * Opaque reference of the sender on that channel: a KEYED hash (HMAC with a host secret) computed by the
     * host, never a plain hash (guessable from a known chat id, address or number) nor the raw channel id.
     */
    ref: string;
    participantId: string;
    assurance: Assurance;
};
