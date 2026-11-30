/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/** `text` with the control, bidirectional and U+200B / U+2060 / U+FEFF characters dropped (newlines and tabs kept); the joiners U+200C / U+200D stay. */
export declare function dropControls(text: string): string;
/** `text` with the joiners U+200C / U+200D dropped inside or next to an address token, and kept everywhere else (a ZWJ emoji, a Persian ZWNJ). */
export declare function dropJoinersNearLinks(text: string): string;
/**
 * Text that no WhatsApp marker can restyle: controls dropped, every marker character a look-alike, a leading `>` of a line a
 * look-alike. The characters of an address are kept (an underscore or a tilde is part of a link) except the markers stuck to its
 * end and those that could pair inside the addresses of the text (`pairedMarks`). Same length as the input unless controls (or the
 * zero-width characters) were dropped. Linear: every pass is a single scan (the joiner pass looks at one blank-free token at a time, with fixed-width patterns).
 */
export declare function neutralizeMarkup(text: string): string;
/** `text` cut to `max` UTF-16 units, never inside a surrogate pair; the last unit is `…`. */
export declare function cutSafe(text: string, max: number): string;
/** `text` cut to `max` code points (the last becomes `…`). */
export declare function boundCodePoints(text: string, max: number): string;
/**
 * `[head, tail]` of a text whose tail fits `max` units and where nothing is lost (head + tail are the text, blanks at the cut
 * aside): the buttons of an interactive message carry a body of 1024 units, the text before it goes as its own message.
 */
export declare function splitTail(text: string, max: number): readonly [head: string, tail: string];
