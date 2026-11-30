/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { RenderPlan, Ticket } from '../../facade/esm/index.js';
/** The phases of a question card (contract §2, `QuestionCard` states `open`, `urgent`, `answered`, `expired`, `cancelled`). */
export type Phase = 'open' | 'urgent' | 'answered' | 'expired' | 'cancelled' | 'closed';
/** A ticket with the plan projected for it: the unit the card keeps (a stale plan is never shown with a newer ticket). */
export interface SeenTicket {
    ticket: Ticket;
    plan: RenderPlan;
}
/** Whole seconds until the expiry on the host's clock (never below zero). */
export declare function secondsLeft(expiresAt: number, now: number): number;
/**
 * The phase on the host's clock: a ticket still `open` past its `expiresAt` is `expired` here, without waiting for the host's
 * next ticket; under `URGENT_SECONDS` it is `urgent`. A status the kit does not know is `closed`: no action, no outcome (R7).
 */
export declare function phaseOf(ticket: Ticket, now: number): Phase;
export declare const isActionable: (phase: Phase) => boolean;
/**
 * R5: a closed ticket never becomes actionable again here. After a closure was seen, an `open` ticket of the same id reopens
 * the card only if its `expiresAt` is later than the closed one's (the host reopened it with a new deadline); an older `open`
 * ticket that arrives late is ignored, with its plan. Anything else is accepted.
 */
export declare function acceptTicket(kept: SeenTicket, incoming: SeenTicket): SeenTicket;
