/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { CommandBinding } from "./CommandBinding";
import type { CommandSpec } from "./CommandSpec";
import type { SlotEntry } from "./SlotEntry";
/**
 * The commands of a conversation (`CoreConfig.commands`).
 */
export type CommandPolicy = {
    catalogue: Array<CommandSpec>;
    /**
     * Names of each slot kind (replaced kind by kind by the `commandSlots` event).
     */
    slots: {
        [key in string]?: Array<SlotEntry>;
    };
    /**
     * The command table of message cards and chips.
     */
    bindings: Array<CommandBinding>;
};
