/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ClaimKind } from "./ClaimKind";
/**
 * A reservation of an open ticket: other answers, the expiry sweep and cancellation wait until it lapses.
 */
export type TicketClaim = {
    kind: ClaimKind;
    /**
     * The claim lapses at this instant (host ms); it is also the claim's token.
     */
    until: number;
};
