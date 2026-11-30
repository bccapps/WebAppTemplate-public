/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { OutcomeDispatch } from "./OutcomeDispatch";
import type { Question } from "./Question";
import type { TicketAnswer } from "./TicketAnswer";
import type { TicketClaim } from "./TicketClaim";
import type { TicketStatus } from "./TicketStatus";
/**
 * A ticket: the live state of a question.
 */
export type Ticket = {
    /**
     * Opaque id of the host (never inside a channel button).
     */
    id: string;
    question: Question;
    /**
     * Participant ids that may answer.
     */
    recipients: Array<string>;
    status: TicketStatus;
    /**
     * Current expiry (a reopen may move it from the question's own `expiresAt`).
     */
    expiresAt: number;
    claim?: TicketClaim;
    /**
     * Present iff `status` is `answered` (enforced by E2).
     */
    answer?: TicketAnswer;
    /**
     * A code of the app, present iff `status` is `cancelled` (enforced by E2).
     */
    cancelReason?: string;
    dispatch: OutcomeDispatch;
};
