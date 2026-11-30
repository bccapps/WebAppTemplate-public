/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ActionStyle } from "./ActionStyle";
import type { ButtonSource } from "./ButtonSource";
/**
 * One button to show under the last chunk. The press comes back as `press { cardRef, actionIndex }` (§3.7); `id`
 * is the id of the action or of the option that the button stands for.
 */
export type RenderButton = {
    /**
     * Id of the action (`approve`) or of the choice option.
     */
    id: string;
    /**
     * The label as shown: rendered, masked, cut to the surface's `labelMax` (a cut label ends with `…`).
     */
    label: string;
    style: ActionStyle;
    /**
     * Row of the button, from 0 (`perRow` buttons to a row).
     */
    row: number;
    /**
     * The element the action belongs to (contract 1.3.0: always written by `project`; absent from a plan of an
     * older core).
     */
    source?: ButtonSource;
    /**
     * Index of the action (or option) within its element: the `press.actionIndex` of this button (contract
     * 1.3.0, written with `source`).
     */
    index?: number;
};
