/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { RecallDropped } from "./RecallDropped";
/**
 * The memory block laid out for one participant (contract 1.15.0), present when the request had `recall`.
 */
export type RecallAnswer = {
    /**
     * The block, in its "data, not instructions" envelope; absent when no memory is left to show.
     */
    text?: string;
    /**
     * Ids of the memories the block shows, in the order of the request.
     */
    used: Array<string>;
    dropped: RecallDropped;
};
