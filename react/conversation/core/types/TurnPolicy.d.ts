/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * Written turns (lot E4).
 */
export type TurnPolicy = {
    /**
     * Lines of one author less than this apart form one turn, ms; 0 = every line is a turn.
     */
    burstMs: number;
};
