/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { InboundInput } from "./InboundInput";
import type { InboundNlu } from "./InboundNlu";
import type { InboundSender } from "./InboundSender";
import type { Trust } from "./Trust";
/**
 * A normalised input from any channel: what a connector's `parseUpdate` produces and the host completes.
 */
export type InboundEvent = {
    /**
     * When the host received it, host ms (never decreasing within a conversation).
     */
    t: number;
    /**
     * Channel kind (`inapp`, `telegram`, `voice`, `a2a`…).
     */
    channel: string;
    /**
     * Surface profile id it came through (`web`, `quest`, `telegram`…); absent when no surface carried it.
     */
    surface?: string;
    sender: InboundSender;
    /**
     * Trust the host grants the input (plan §7); the core never raises it (an `external` participant stays
     * `untrusted`, lot E3).
     */
    trust: Trust;
    /**
     * Dedupe key: unique per update of the channel (Telegram `update_id`, Slack `event_id`, the app's nonce),
     * namespaced by the host; an update already seen is resolved `reject { duplicate }`. Never a content.
     */
    updateRef: string;
    input: InboundInput;
    /**
     * What the host's own classification (its embedding model) made of this line (§3.8, §3.10); absent = none.
     */
    nlu?: InboundNlu;
};
