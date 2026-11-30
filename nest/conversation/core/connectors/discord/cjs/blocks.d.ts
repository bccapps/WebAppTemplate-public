/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { RenderPlan, SignedButton } from '../../core/cjs/index.js';
export declare const MAX_CONTENT_UNITS = 2000;
export declare const MAX_CHUNKS = 3;
/** Messages one delivery may become once sanitizing has split long chunks. */
export declare const MAX_MESSAGES = 10;
export declare const MAX_BUTTONS = 25;
export declare const MAX_PER_ROW = 5;
export declare const MAX_ROWS = 5;
export declare const MAX_LABEL_UNITS = 80;
export declare const MAX_CUSTOM_ID_UNITS = 100;
export declare const MAX_EMBEDS = 10;
export declare const MAX_EMBED_TOTAL_UNITS = 6000;
export declare const MAX_TITLE_UNITS = 256;
export declare const MAX_DESCRIPTION_UNITS = 4096;
export declare const MAX_FIELDS = 25;
export declare const MAX_FIELD_NAME_UNITS = 256;
export declare const MAX_FIELD_VALUE_UNITS = 1024;
export interface DiscordField {
    readonly name: string;
    readonly value: string;
    readonly inline: false;
}
export interface DiscordEmbed {
    readonly title?: string;
    readonly url?: string;
    readonly description?: string;
    readonly color?: number;
    readonly fields?: readonly DiscordField[];
    readonly footer?: {
        readonly text: string;
    };
}
export interface DiscordButton {
    readonly type: 2;
    readonly style: number;
    readonly label: string;
    readonly custom_id: string;
}
export interface ActionRow {
    readonly type: 1;
    readonly components: readonly DiscordButton[];
}
/** One message minus the addressing. `suppressEmbeds`: link previews off (set on the text path only: the flag hides ALL embeds). */
export interface DiscordMessage {
    readonly content?: string;
    readonly embeds?: readonly DiscordEmbed[];
    readonly components?: readonly ActionRow[];
    readonly suppressEmbeds: boolean;
}
/** The code of the first reason the plan cannot go as text, or null. A plan with no chunk is for the caller to judge. */
export declare function textProblem(plan: RenderPlan): string | null;
/**
 * The action rows of the plan's signed buttons, in order, one row per `button.row`, the signed payload as each `custom_id`; `[]`
 * when there is none; `'BAD_BUTTONS'` beyond 25 buttons, 5 to a row or 5 rows, with an unreadable label, a payload that is not a
 * `custom_id` or the same payload twice (Discord refuses a duplicate `custom_id` in a message).
 */
export declare function actionRows(buttons: readonly SignedButton[]): ActionRow[] | 'BAD_BUTTONS';
interface Rich {
    readonly content?: string;
    readonly embeds: readonly DiscordEmbed[];
}
/**
 * The drawing of `plan.blocks`, or null when the chunks go out instead: no blocks, a block that cannot be drawn, one over a limit,
 * or no card to draw (a plan of prose goes as the core's own chunks) / only blank cards. A plan with NO chunk is all blocks: its
 * drawing is returned even when it is empty (a set of choices whose buttons are all there is), the buttons go under it.
 */
export declare function richOf(plan: RenderPlan): Rich | null;
/**
 * The messages of a plan and its signed buttons: one message of embeds when `plan.blocks` can all be drawn and fit, else one
 * message per chunk with the buttons under the last. `[]` when there is nothing to send; a code string (`MARKUP_UNSUPPORTED`,
 * `TOO_MANY_CHUNKS`, `CHUNK_EMPTY`, `CHUNK_TOO_LONG`, `BAD_BUTTONS`, `BUTTONS_WITHOUT_TEXT`) when the plan breaks the profile.
 */
export declare function buildMessages(plan: RenderPlan, buttons: readonly SignedButton[]): DiscordMessage[] | string;
export {};
