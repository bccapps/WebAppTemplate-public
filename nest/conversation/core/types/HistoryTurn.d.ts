/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { HistoryRole } from "./HistoryRole";
import type { Trust } from "./Trust";
/**
 * One turn of a history: one message, oldest first.
 */
export type HistoryTurn = {
    role: HistoryRole;
    /**
     * The message as text (another agent's prefixed `[Label] `).
     */
    text: string;
    messageId: string;
    /**
     * Participant id of the author.
     */
    author: string;
    /**
     * When the message was written, host ms.
     */
    at: number;
    /**
     * The trust of the message (`provenance.trust`), reported as it is: never raised, and never dropped on the
     * way to the brain.
     */
    trust: Trust;
    /**
     * `true` when this turn is the reply of a participant that was cut short: its `text` is what was HEARD of it
     * (`heard` of the request, contract 1.12.0), not what was generated. The host passes it on to the brain so that
     * the brain's own interruption marker follows the text (the marker and its language are the brain's, not the
     * core's). Absent otherwise, never `false`.
     */
    interrupted?: boolean;
};
