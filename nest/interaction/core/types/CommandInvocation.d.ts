/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { InvocationSource } from "./InvocationSource";
/**
 * What `Resolution::command` adds when the command is one of the catalogue: which, how, with what.
 */
export type CommandInvocation = {
    command: string;
    source: InvocationSource;
    /**
     * Slot kind → `SlotEntry.id`.
     */
    slots: {
        [key in string]?: string;
    };
    /**
     * The message whose card or chip was pressed (`button`, `chip`).
     */
    cardRef?: string;
};
