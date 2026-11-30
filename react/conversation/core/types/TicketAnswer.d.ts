/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * The answer that closed a ticket: EXACTLY ONE of `actionId` (a button of the question) or `text` (free text,
 * only when the question has `allowFreeText`), enforced by the E2 validation. Two optional fields rather than a
 * tagged union: the other fields (`via`, `answeredBy`, `at`) are shared, a union would repeat them in each variant.
 * `text` is user content (not an id): stored in tickets and snapshots, covered when a participant is forgotten.
 */
export type TicketAnswer = {
    /**
     * Id of the chosen action; absent when the answer is free text.
     */
    actionId?: string;
    /**
     * The answerer's own words; absent when an action was chosen.
     */
    text?: string;
    /**
     * Channel kind it came through.
     */
    via: string;
    /**
     * Participant id of the answerer.
     */
    answeredBy: string;
    at: number;
};
