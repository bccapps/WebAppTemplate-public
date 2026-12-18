/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { RecallBudget } from "./RecallBudget";
import type { RecallItem } from "./RecallItem";
/**
 * The memories the host recalled for one participant, most relevant first (contract 1.15.0, `docs/history.md` §2quater).
 */
export type HistoryRecall = {
    items: Array<RecallItem>;
    budget: RecallBudget;
    /**
     * The owner whose turn is being answered (contract 1.16.0): a participant id, a human other than
     * `forParticipant`. The HOST sets it only when the turn the participant answers is the owner's own (typed, or
     * spoken and identified as the owner): the core cannot know who is speaking and trusts this field, so it is the
     * only gate of `ownerFact` memories. Required by an `ownerFact` item (refused otherwise), shown as the owner's
     * statement under the owner's label, and dropped whole when `exclusions.authors` holds the owner. Absent = no
     * `ownerFact` accepted, every byte as before 1.16.0.
     */
    owner?: string;
};
