/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { RenderPlan, SignedButton } from '../../core/cjs/index.js';
export declare const MAX_TEXT_UNITS = 3000;
export declare const MAX_CHUNKS = 3;
export declare const MAX_BLOCKS = 50;
export declare const MAX_BUTTONS = 25;
export declare const MAX_PER_ROW = 5;
export declare const MAX_LABEL_UNITS = 75;
export declare const MAX_VALUE_UNITS = 2000;
/** `fields` of one `section` block. */
export declare const MAX_SECTION_FIELDS = 10;
export declare const MAX_FIELD_UNITS = 2000;
/** Text of a `context` element: kept to 2000 to stay well inside the documented limit (to be confirmed). */
export declare const MAX_CONTEXT_UNITS = 2000;
export type SlackBlock = Readonly<Record<string, unknown>>;
/** One `chat.postMessage` / `chat.update` payload minus the addressing: `text` is the notification fallback when `blocks` exist. */
export interface SlackMessage {
    readonly text?: string;
    readonly blocks?: readonly SlackBlock[];
    /** Whether Slack reads the text as mrkdwn (false for a `plain` plan). */
    readonly mrkdwn: boolean;
}
/** The code of the first reason the plan cannot go as text, or null. A plan with no chunk is for the caller to judge. */
export declare function textProblem(plan: RenderPlan): string | null;
/**
 * The `actions` blocks of the plan's signed buttons, in order, one block per `button.row`, the signed payload as each button's
 * `value`; `[]` when there is none; `'BAD_BUTTONS'` beyond 25 buttons or 5 to a row, or with an unreadable label or value.
 */
export declare function actionBlocks(buttons: readonly SignedButton[]): SlackBlock[] | 'BAD_BUTTONS';
/** The Block Kit blocks of `plan.blocks`, or null when the chunks go out instead (no blocks, one the connector cannot draw, one over a limit). */
export declare function blockKitOf(plan: RenderPlan): SlackBlock[] | null;
/**
 * The messages of a plan and its signed buttons: one Block Kit message when `plan.blocks` can all be drawn and fit, else one
 * message per chunk with the buttons under the last. `[]` when there is nothing to send; a code string (`MARKUP_UNSUPPORTED`,
 * `TOO_MANY_CHUNKS`, `CHUNK_EMPTY`, `CHUNK_TOO_LONG`, `BAD_BUTTONS`, `BUTTONS_WITHOUT_TEXT`) when the plan breaks the profile.
 */
export declare function buildMessages(plan: RenderPlan, buttons: readonly SignedButton[]): SlackMessage[] | string;
