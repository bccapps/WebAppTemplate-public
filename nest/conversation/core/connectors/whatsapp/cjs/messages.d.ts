/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { RenderPlan, SignedButton } from '../../core/cjs/index.js';
export declare const MAX_TEXT_UNITS = 4096;
export declare const MAX_CHUNKS = 3;
export declare const MAX_BUTTONS = 3;
export declare const MAX_BUTTON_TITLE_UNITS = 20;
export declare const MAX_BUTTON_ID_UNITS = 256;
export declare const MAX_BUTTON_BODY_UNITS = 1024;
export interface ReplyButton {
    readonly id: string;
    readonly title: string;
}
export type WhatsAppMessage = {
    readonly type: 'text';
    readonly body: string;
} | {
    readonly type: 'buttons';
    readonly body: string;
    readonly buttons: readonly ReplyButton[];
};
/** The reply buttons of the plan's signed buttons (title cleaned, id = the signed payload), or the code of what is wrong. */
export declare function replyButtons(buttons: readonly SignedButton[]): ReplyButton[] | string;
/**
 * The messages of a plan, in order, or the code of the first thing wrong with it (`MARKUP_UNSUPPORTED`, `TOO_MANY_CHUNKS`,
 * `CHUNK_EMPTY`, `CHUNK_TOO_LONG`, `TOO_MANY_BUTTONS`, `BAD_BUTTONS`, `DUPLICATE_BUTTON_TITLE`, `BUTTONS_WITHOUT_TEXT`). `[]` when
 * there is nothing to send (attachments only, or an empty plan).
 */
export declare function buildMessages(plan: RenderPlan, buttons: readonly SignedButton[]): WhatsAppMessage[] | string;
