/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { CardState } from "./CardState";
import type { MarkupKind } from "./MarkupKind";
import type { RenderField } from "./RenderField";
import type { TicketClosure } from "./TicketClosure";
/**
 * One structured element of a plan (contract 1.3.0), for a surface that draws cards itself. Built from the same
 * texts as the chunks (one code path): cleaned, masked of known secrets, translated, links sanitised; the texts of
 * a block are plain text, except a `text` block, written in `markup`. A block is never cut to `maxLen` (the
 * chunks are), and a block never carries an action: the buttons of the plan name their element (`source`).
 */
export type RenderBlock = {
    "type": "text";
    markup: MarkupKind;
    text: string;
} | {
    "type": "card";
    part: number;
    cardType: string;
    ref: string;
    state: CardState;
    /**
     * The state in the words of the request's language (`open`, `ouverte`: the core's own table, contract 1.5.0),
     * for a connector that has no translations of its own. Always written by `project`; absent from a plan of an
     * older core.
     */
    stateLabel?: string;
    title: string;
    fields: Array<RenderField>;
    url?: string;
} | {
    "type": "choices";
    part: number;
    prompt?: string;
} | {
    "type": "notice";
    text: string;
} | {
    "type": "attachment";
    ref: string;
    mime: string;
    name: string;
    size: number;
    carried: boolean;
} | {
    "type": "progress";
    label: string;
    permille?: number;
} | {
    "type": "summary";
    title: string;
    body?: string;
    fields: Array<RenderField>;
    url?: string;
} | {
    "type": "outcome";
    closure: TicketClosure;
    actionId?: string;
    label?: string;
    text?: string;
    via?: string;
    answeredBy?: string;
    /**
     * The sentence the chunks write for this outcome, in the request's language and the core's own words
     * (`Answered: Approve, on telegram`, `This question expired.`; contract 1.5.0): plain text, masked, for a
     * connector that draws the block itself and has no translations. Always written by `project`; absent from
     * a plan of an older core.
     */
    line?: string;
} | {
    "type": "answerOn";
    channels: Array<string>;
    /**
     * The sentence the chunks write (`Answer this on: the app, telegram.`), in the request's language
     * (contract 1.5.0): plain text, for a connector that draws the block itself. Always written by `project`;
     * absent from a plan of an older core.
     */
    line?: string;
};
