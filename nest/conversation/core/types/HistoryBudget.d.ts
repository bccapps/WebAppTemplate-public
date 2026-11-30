/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * The size of a history; the oldest turns are cut first. At least one bound.
 */
export type HistoryBudget = {
    /**
     * Most turns.
     */
    maxTurns?: number;
    /**
     * Most text, UTF-16 code units summed over the turns' texts (as every length of the wire). A single turn longer
     * than this is cut on a character boundary and ends with an ellipsis marker (lot A5), so that the budget holds.
     */
    maxLength?: number;
};
