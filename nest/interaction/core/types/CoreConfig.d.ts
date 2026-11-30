/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { AddressDirectory } from "./AddressDirectory";
import type { AddressingPolicy } from "./AddressingPolicy";
import type { CommandPolicy } from "./CommandPolicy";
import type { ConfirmationPolicy } from "./ConfirmationPolicy";
import type { Conversation } from "./Conversation";
import type { DedupePolicy } from "./DedupePolicy";
import type { SurfaceProfile } from "./SurfaceProfile";
import type { TicketPolicy } from "./TicketPolicy";
import type { TurnPolicy } from "./TurnPolicy";
/**
 * What a conversation is created with (`new`); kept whole in the snapshot.
 */
export type CoreConfig = {
    conversation: Conversation;
    /**
     * Surface profiles of the host, beside the shipped ones (an input's `surface` names one or the other).
     */
    surfaces?: Array<SurfaceProfile>;
    /**
     * Absent = every line is a turn.
     */
    turns?: TurnPolicy;
    /**
     * Absent = the core's defaults (lot E3).
     */
    dedupe?: DedupePolicy;
    /**
     * Absent = the core's defaults, those of vx-public `interaction` (lot E2).
     */
    tickets?: TicketPolicy;
    /**
     * What addressing knows beyond the participants (§3.8, lot A2); absent = no group, everyone available.
     */
    directory?: AddressDirectory;
    /**
     * Absent = no addressing: `utterance.to` stays empty (§3.8, lot A2).
     */
    addressing?: AddressingPolicy;
    /**
     * Absent = no catalogue: a `/name` command is passed on as is, a message card's press is `unknownCard`
     * (§3.10, lot A4).
     */
    commands?: CommandPolicy;
    /**
     * Absent = no written confirmation can be opened (§3.10, lot A4).
     */
    confirmations?: ConfirmationPolicy;
};
