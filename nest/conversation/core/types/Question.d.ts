/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ActionButton } from "./ActionButton";
import type { Assurance } from "./Assurance";
import type { QuestionCategory } from "./QuestionCategory";
import type { QuestionSummary } from "./QuestionSummary";
/**
 * A question: opens a ticket that the first valid answer closes. Agent dialogs and tool approvals are questions too.
 */
export type Question = {
    /**
     * Key of the app's answer handler (`mcp.approval`).
     */
    kind: string;
    source: string;
    /**
     * Unique per (source, correlationId): asking again returns the existing ticket.
     */
    correlationId: string;
    category: QuestionCategory;
    summary: QuestionSummary;
    /**
     * 2 to 4 actions (validated by lot E2).
     */
    actions: Array<ActionButton>;
    expiresAt: number;
    /**
     * Channel kinds that may answer; absent = every channel able to reply.
     */
    answerableFrom?: Array<string>;
    /**
     * The answer needs a recent proof of identity: only an `in_app` surface with a fresh proof brings it.
     * `true` implies an effective minimum assurance of `stepUp`; a contradiction (`true` with an explicit
     * `minAssurance` below `stepUp`) is rejected by the E2 validation.
     */
    freshProof?: boolean;
    /**
     * The weakest identity assurance an answer may come with (plan §7); absent = the host's default (or
     * `stepUp` when `freshProof` is `true`).
     */
    minAssurance?: Assurance;
    /**
     * Whether the answerer may reply with free text instead of picking an action (`TicketAnswer.text`); absent
     * = `false`. The text is user content: stored in tickets and snapshots, covered when a participant is forgotten.
     */
    allowFreeText?: boolean;
};
