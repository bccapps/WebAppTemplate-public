/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * Interactive buttons a surface can show under a message. The variants without field are written `{}` (not unit
 * variants): serde ignores a foreign field next to the tag of a unit variant, which `deny_unknown_fields` must refuse.
 */
export type ButtonSupport = {
    "type": "none";
} | {
    "type": "inline";
    /**
     * Most buttons one message carries.
     */
    max: number;
    /**
     * Most buttons on one row.
     */
    perRow: number;
    /**
     * Longest button label.
     */
    labelMax: number;
};
