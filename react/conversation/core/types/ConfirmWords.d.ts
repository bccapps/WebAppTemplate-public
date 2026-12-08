/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * The words that answer a confirmation in one language; a line answers when one of them opens it, and a yes only
 * when nothing but other yes phrases, benign phrases and fillers follows it (docs/commands.md §9).
 */
export type ConfirmWords = {
    yes: Array<string>;
    no: Array<string>;
    /**
     * Abandon the whole action (« annule », « cancel »), not only refuse it.
     */
    cancel: Array<string>;
    /**
     * Words that put a yes in doubt when they follow it (« mais », « attends », « pas », « but », « wait »): the line
     * answers nothing, never yes. A no or cancel phrase after a yes needs no veto (the line is that answer). Absent =
     * none. Since contract 1.7.0.
     */
    vetoes?: Array<string>;
    /**
     * Courtesy and assent words that may come with a yes without changing it (« merci beaucoup », « super », « por
     * favor », « thank you »); they never answer alone. After a leading yes, every other word (one that is neither a
     * yes, a benign phrase nor a filler of the core) leaves the line unanswered. Absent = none: only yes phrases and
     * fillers may follow a yes. Since contract 1.8.0.
     */
    benign?: Array<string>;
};
