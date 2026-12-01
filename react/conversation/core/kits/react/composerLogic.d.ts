/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { InboundInput } from '../../facade/esm/index.js';
export interface ParsedCommand {
    name: string;
    args: string[];
}
/**
 * A line that starts with `/` is a command (`command { name, args }`): split on spaces, the name taken as typed (the core
 * compares it exactly, docs/commands.md §5). A lone `/` or `/ x` is not a command: it goes out as text.
 */
export declare function parseSlash(line: string): ParsedCommand | null;
export interface LineContext {
    intent?: string | undefined;
    replyTo?: string | undefined;
    replyToCard?: string | undefined;
    threadId?: string | undefined;
}
/** The input a line becomes: a command, or a text with the recognised intent and the reply context (never more than the gesture gave). */
export declare function inputOfLine(line: string, context: LineContext): InboundInput;
/** The `lang` key of a core request: BCP 47 with a dash (`en_US` becomes `en-US`). */
export declare function coreLang(lang: string): string;
/** Lines past this length are not offered to the recognisers (the core bounds what it reads). */
export declare const RECOGNISE_MAX = 2000;
/** The `@query` the caret sits in: where the `@` is and what was typed after it. */
export interface MentionToken {
    start: number;
    query: string;
}
/**
 * The mention being typed at `caret`: an `@` at the start of the text or after a space, followed by up to 40 characters that hold no
 * space and no other `@`. `null` when the caret is not in one (an address such as `ana@host` is not a mention).
 */
export declare function mentionAt(text: string, caret: number): MentionToken | null;
/** The text and the caret after a mention is chosen: `@query` becomes `insert` and a space. */
export declare function insertMention(text: string, caret: number, token: MentionToken, insert: string): {
    text: string;
    caret: number;
};
