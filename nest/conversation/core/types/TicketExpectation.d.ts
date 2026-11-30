/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { OutcomeDispatch } from "./OutcomeDispatch";
import type { TicketClaim } from "./TicketClaim";
import type { TicketStatus } from "./TicketStatus";
/**
 * What the stored row of a ticket must still be for a `persistTicket` to be written: the guard of a conditional
 * write, modelled on the conditional statements of vx-public's `InteractionTicketService`. The host turns it into
 * ONE statement, `UPDATE … SET <the new row> WHERE id = :id AND` each condition below, and answers it with a
 * `ticketSync` of the row it then holds (`affected = 0`: the winner's row, re-read).
 *
 * - `status` = the stored status;
 * - `claim` (an OPEN stored row only; a closed row holds none) present = the stored claim (marker `kind`, token
 *   `until`) is exactly this one; absent = the ticket must hold no claim, or one lapsed at `at` (stored
 *   `until <= at`), as the taker of a lapsed claim needs;
 * - `dispatch` (a CLOSED stored row, or the closed row a `reopen` opens) present = the stored hand-over state is
 *   exactly this one, the state the core saw: a hand-over that moved on (done, taken again, retried) is not
 *   written over; absent on an open row;
 * - the expiry is compared against `at`, the host time of the transition: a ticket moves to `answered` only if
 *   `expiresAt > at`, to `expired` only if `expiresAt <= at`, and an open ticket's claim is taken only if
 *   `expiresAt > at` (the same comparison, the same `at`: never the host's own clock). For a close under a claim,
 *   `at` is the instant the claim was taken (docs/contract.md §4).
 */
export type TicketExpectation = {
    status: TicketStatus;
    /**
     * Absent = the claim must be free, or lapsed at `at`.
     */
    claim?: TicketClaim;
    /**
     * The instant of the transition, host ms: the reference of the claim's lapse and of the expiry comparison.
     */
    at: number;
    /**
     * Hand-over guard of a write on a closed row (and of a `reopen`): the stored `dispatch` must equal this exactly.
     */
    dispatch?: OutcomeDispatch;
};
