/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { RenderPlan, SignedButton } from '../../core/cjs/index.js';
export declare const MAX_MESSAGE_UNITS = 4096;
export declare const MAX_CHUNKS = 3;
export declare const MAX_BUTTONS = 20;
export declare const MAX_PER_ROW = 8;
export declare const MAX_LABEL_UNITS = 64;
export declare const MAX_CALLBACK_BYTES = 64;
export interface InlineKeyboard {
    readonly inline_keyboard: ReadonlyArray<ReadonlyArray<{
        readonly text: string;
        readonly callback_data: string;
    }>>;
}
/** The empty keyboard: what an edit sends to remove the buttons of a message. */
export declare const NO_KEYBOARD: InlineKeyboard;
/** A chat id as the Bot API takes it (a safe integer), or null: the address is data of the host, checked, never echoed. */
export declare function chatIdOf(address: string): number | null;
/** A message id of the channel (what `sent` returned) as the Bot API takes it, or null. */
export declare function messageIdOf(ref: string): number | null;
/** The code of the first reason the plan cannot go as text, or null. A plan with no text is `edit`'s business (`textless`). */
export declare function textProblem(plan: RenderPlan): string | null;
/**
 * The inline keyboard of the plan's signed buttons, in order, grouped by `button.row`; `null` when there is none. Refused
 * (`BAD_KEYBOARD`, as a string) beyond 20 buttons or 8 to a row, with an unreadable label or payload.
 */
export declare function keyboardOf(buttons: readonly SignedButton[]): InlineKeyboard | null | 'BAD_KEYBOARD';
