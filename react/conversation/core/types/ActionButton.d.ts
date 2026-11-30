/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ActionStyle } from "./ActionStyle";
import type { Text } from "./Text";
/**
 * A button of a card or a question.
 */
export type ActionButton = {
    /**
     * Stable id of the action (`approve`, `deny`…).
     */
    id: string;
    label: Text;
    style: ActionStyle;
};
