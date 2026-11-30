/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/** Mention tokens opened and broadcast words defused: the text reads the same, nothing in it is a mention. Idempotent. */
export declare function defuse(text: string): string;
/** `\`, `*`, `_`, `~`, a backtick, `|`, `[` and `<` escaped anywhere; `-`, `+`, `#`, `>` and `1.` at the start of a line; then defused. */
export declare function escapeMarkdown(text: string): string;
/**
 * The `md` text of a plan made safe for Discord: mentions and broadcasts defused (everywhere), masked links to http(s) written
 * with their address, every other `[` outside a code span escaped. Escape pairs and code spans pass untouched; an unclosed code
 * span is not one (its content is treated as text, the stricter reading). Linear apart from the code-span search, which fails
 * at most once per backtick-run length.
 */
export declare function sanitizeMd(text: string): string;
/**
 * `text` in pieces of at most `max` UTF-16 units, cut at a line break or a space where there is one and outside a code span or
 * fenced block where it can be; no piece is blank. A span longer than `max` is still cut: `splitSanitized` is what makes the
 * pieces safe again.
 */
export declare function splitSafe(text: string, max: number): string[];
/**
 * The `md` text of a chunk as messages of at most `max` units, every piece safe ON ITS OWN: cutting a sanitised text can split a
 * code span (the `[x](url)` that was code in the whole is a live masked link in the piece that lost its opening backtick), so each
 * piece goes through `sanitizeMd` again (idempotent on a piece that is safe) and one it makes longer is cut again, until no piece
 * changes. Null when that does not settle within `MAX_SETTLE_ROUNDS` (never a piece that is not safe).
 */
export declare function splitSanitized(text: string, max: number): string[] | null;
/** `text` cut to `max` UTF-16 units, never inside a surrogate pair or after a lone `\`; the last unit is `…`. */
export declare function cutSafe(text: string, max: number): string;
/** `text` cut to `max` code points (the last becomes `…`). */
export declare function boundCodePoints(text: string, max: number): string;
/** What a person typed into a command option: line breaks normalised, control characters dropped, trimmed. */
export declare function cleanInbound(text: string): string;
