/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { TicketAnswer } from "./TicketAnswer";
import type { TicketClosure } from "./TicketClosure";
/**
 * The outcome handed to the app's handler of the question's kind (idempotent by `ticketId`).
 */
export type TicketOutcome = {
    ticketId: string;
    kind: string;
    source: string;
    correlationId: string;
    closure: TicketClosure;
    /**
     * Present iff `closure` is `answered` (enforced by E2).
     */
    answer?: TicketAnswer;
    at: number;
};
