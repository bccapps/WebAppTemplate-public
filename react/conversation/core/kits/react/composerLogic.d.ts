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
    /** Read a leading `/` as a command (default). `false`: every line goes out as a `text` (`ComposerProps.commands: false`). */
    slash?: boolean | undefined;
    intent?: string | undefined;
    replyTo?: string | undefined;
    replyToCard?: string | undefined;
    threadId?: string | undefined;
}
/** The input a line becomes: a command, or a text with the recognised intent and the reply context (never more than the gesture gave). */
export declare function inputOfLine(line: string, context: LineContext): InboundInput;
/** `parseSlash` unless the composer reads no commands (`commands: false`): then no line is one. */
export declare function commandOfLine(line: string, slash: boolean): ParsedCommand | null;
/**
 * How many staged files will count toward `maxFiles`: the ones that will be sent (or are still going up). A file the app refused stays
 * listed but never leaves, so it does not take a place.
 */
export declare function countedFiles<T>(files: T[], refused: (file: T) => boolean): number;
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
