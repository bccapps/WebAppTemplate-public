/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * Bounds of the ticket lifecycle (lot E2).
 */
export type TicketPolicy = {
    /**
     * Longest lifetime of a question, and of a reopened one, ms.
     */
    maxTtlMs: number;
    /**
     * Lease of the claim under which an answer consumes its step-up proof, ms.
     */
    proofClaimMs: number;
    /**
     * Attempts at handing an outcome over before it is given up.
     */
    dispatchAttempts: number;
};
