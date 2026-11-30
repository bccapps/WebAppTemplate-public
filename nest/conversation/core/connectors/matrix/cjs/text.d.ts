/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/** Text kept from one message (code points), like the other connectors (vx-public bounds an inbound text to 4000). */
export declare const INBOUND_MAX_CHARS = 4000;
/** The text stripped of control characters, trimmed, cut to `max` code points (the last becomes `…`). */
export declare function boundText(text: string, max?: number): string;
/**
 * The body of a reply without the quoted fallback older clients put first (`> <@alice:example.org> quoted…` lines, then a blank
 * line; removed from the spec in v1.13, still sent by some clients). Only a leading block of `>` lines ended by a blank line is
 * removed: a message that merely starts with a quote of its own keeps it.
 */
export declare function stripReplyFallback(body: string): string;
/** `!name arg…` → the command (name lower case, args split on blanks); null for any other text. */
export declare function commandOf(text: string): {
    name: string;
    args: string[];
} | null;
