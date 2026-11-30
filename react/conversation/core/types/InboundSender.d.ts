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
 * The sender of an input, as the host resolved it from its channel identities (§3.2).
 */
export type InboundSender = {
    /**
     * The sender's reference on the channel: the host's KEYED hash (`ChannelIdentity.ref`), never the raw id.
     */
    ref: string;
    /**
     * The participant this identity belongs to; absent for an unknown sender.
     */
    participantId?: string;
    /**
     * How strongly the identity is tied to the participant (`none` for an unknown sender); `stepUp` only with a
     * fresh proof inside the app, which the host keeps.
     */
    assurance: Assurance;
};
