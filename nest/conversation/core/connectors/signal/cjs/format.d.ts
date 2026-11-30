/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/** `text` with the control, bidirectional and placeholder characters dropped (newlines and tabs kept). */
export declare function dropControls(text: string): string;
/** `text` cut to `max` code points (the last becomes `…`). */
export declare function boundCodePoints(text: string, max: number): string;
/** Text kept from one inbound message (code points), like the other connectors (vx-public bounds an inbound text to 4000). */
export declare const INBOUND_MAX_CHARS = 4000;
/** The text of an inbound message: controls dropped, line ends unified, trimmed, bounded (`…` last); empty when nothing is left. */
export declare function boundText(text: string): string;
/** `/name arg…` → the command (name lower case, args split on blanks, never traced); null for any other text. */
export declare function commandOf(text: string): {
    name: string;
    args: string[];
} | null;
