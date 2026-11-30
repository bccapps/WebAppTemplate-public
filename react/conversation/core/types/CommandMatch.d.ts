/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * A command of the catalogue recognised in a line (`util matchCommand`).
 */
export type CommandMatch = {
    command: string;
    /**
     * Slot kind → `SlotEntry.id`.
     */
    slots: {
        [key in string]?: string;
    };
    /**
     * The language of the pattern that matched.
     */
    lang: string;
};
