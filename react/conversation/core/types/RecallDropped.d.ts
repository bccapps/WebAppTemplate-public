/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * How many recalled memories the core did not show, by reason (contract 1.15.0).
 */
export type RecallDropped = {
    /**
     * Memories with a source the participant may not see (excluded message or author, deleted or hidden message of
     * the window, author unknown without a label).
     */
    excluded: number;
    /**
     * Memories cut by the budget (the least relevant: the shown ones are a prefix of the request's order).
     */
    budget: number;
};
