/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * The size of the memory block; at least one bound (contract 1.15.0).
 */
export type RecallBudget = {
    /**
     * Most memories shown.
     */
    maxItems?: number;
    /**
     * Most text of the whole block (envelope included), UTF-16 code units.
     */
    maxLength?: number;
};
