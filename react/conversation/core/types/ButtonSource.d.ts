/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * The element a button's options come from (contract 1.3.0). The press that comes back names it by one rule
 * (docs/inbound.md §3): for `question`, `cardRef` is the ticket id; for `part`, `cardRef` is the id of the message
 * and `actionIndex` the button's `index`, the part being the one at `source.index` of that message.
 */
export type ButtonSource = {
    "type": "part";
    index: number;
} | {
    "type": "question";
};
