"use strict";
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// Discord's markdown: what goes out and what comes in. Discord builds active constructs from a few shapes: angle tokens
// (`<@id>` / `<@!id>` user, `<@&id>` role, `<#id>` channel, `<:name:id>` and `<a:name:id>` emoji, `</name:id>` command, `<id:…>`
// guild navigation, `<t:ts>` timestamp, `<sound:…>` soundboard), bare `@everyone` / `@here`, and masked links `[label](url)` (a label that shows one address
// and goes to another). The core's `md` chunks escape `<` and `~` but leave `@everyone`, `@here`, links of any scheme and the
// masked-link syntax as the author wrote them (corpus `text-urls`), so every text that reaches Discord goes through here:
//  - every angle token above is opened with a zero-width space (`<` + U+200B): it is text, never a mention (the same on a
//    block's plain text and inside code, whatever the code detection below decides); the message also carries
//    `allowed_mentions: { parse: [] }`, the guarantee that nothing pings even if a shape slipped past;
//  - `@everyone` / `@here` get a zero-width space after the `@` (an e-mail address such as `a@here.example` is left alone);
//  - a masked link to an http(s) address is written `label (address)` (the target is visible, a label can no longer hide it),
//    and every other `[` outside code is escaped `\[`, so no masked link can form (`[x](javascript:…)` stays text).
// Plain text (a block's fields, a notice, an acknowledgement text) is escaped whole (`escapeMarkdown`).
// Incoming: a command argument, cleaned and bounded.
Object.defineProperty(exports, "__esModule", { value: true });
Object.defineProperty(exports, "defuse", { enumerable: true, get: function () { return defuse; } });
Object.defineProperty(exports, "escapeMarkdown", { enumerable: true, get: function () { return escapeMarkdown; } });
Object.defineProperty(exports, "sanitizeMd", { enumerable: true, get: function () { return sanitizeMd; } });
Object.defineProperty(exports, "splitSafe", { enumerable: true, get: function () { return splitSafe; } });
Object.defineProperty(exports, "splitSanitized", { enumerable: true, get: function () { return splitSanitized; } });
Object.defineProperty(exports, "cutSafe", { enumerable: true, get: function () { return cutSafe; } });
Object.defineProperty(exports, "boundCodePoints", { enumerable: true, get: function () { return boundCodePoints; } });
Object.defineProperty(exports, "cleanInbound", { enumerable: true, get: function () { return cleanInbound; } });
const ZWSP = '​';
const MENTION_OPEN = /<(?=@[!&]?\d|#\d|a?:\w+:\d|\/[-_\p{L}\p{N} ]{1,32}:\d|id:|t:-?\d|sound:)/gu;
const BROADCAST = /@(everyone|here)/gi;
const LOCAL_PART_CHAR = /[A-Za-z0-9._%+-]/;
const DOMAIN_TAIL = /^[A-Za-z0-9-]*\.[A-Za-z]{2}/;
/** Escape pair, code span (a backtick run closed by a run of the same length), `[`, plain run, lone backtick run, lone backslash. */
const SCAN = /\\[\s\S]|(?<!`)(`+)(?!`)[\s\S]*?[^`]\1(?!`)|\[|[^\\`[]+|`+|\\/g;
const LINK = /\[([^[\]\n\\]{1,300})\]\((https?:\/\/[^\s()<>\\]{1,1800})\)/y;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;
function isAddressInEmail(whole, offset, length) {
    const before = whole.charAt(offset - 1);
    return offset > 0 && LOCAL_PART_CHAR.test(before) && DOMAIN_TAIL.test(whole.slice(offset + length, offset + length + 260));
}
/** Mention tokens opened and broadcast words defused: the text reads the same, nothing in it is a mention. Idempotent. */
function defuse(text) {
    const opened = text.replace(MENTION_OPEN, `<${ZWSP}`);
    return opened.replace(BROADCAST, (word, name, offset) => (isAddressInEmail(opened, offset, word.length) ? word : `@${ZWSP}${name}`));
}
/** `\`, `*`, `_`, `~`, a backtick, `|`, `[` and `<` escaped anywhere; `-`, `+`, `#`, `>` and `1.` at the start of a line; then defused. */
function escapeMarkdown(text) {
    const escaped = text
        .replace(/[\\*_~`|[<]/g, '\\$&')
        .replace(/^([ \t]*)(?:([-+#>])|(\d+)\.)/gm, (_all, space, mark, digits) => (mark === undefined ? `${space}${digits ?? ''}\\.` : `${space}\\${mark}`));
    return defuse(escaped);
}
/** The visible form of a masked link: its target is written out, unless the label is that very address. */
function visibleLink(label, url) {
    return label.trim() === url ? url : `${label} (${url})`;
}
/**
 * The `md` text of a plan made safe for Discord: mentions and broadcasts defused (everywhere), masked links to http(s) written
 * with their address, every other `[` outside a code span escaped. Escape pairs and code spans pass untouched; an unclosed code
 * span is not one (its content is treated as text, the stricter reading). Linear apart from the code-span search, which fails
 * at most once per backtick-run length.
 */
function sanitizeMd(text) {
    const source = defuse(text);
    const scan = new RegExp(SCAN);
    const link = new RegExp(LINK);
    let out = '';
    for (let match = scan.exec(source); match !== null; match = scan.exec(source)) {
        if (match[0] !== '[') {
            out += match[0];
            continue;
        }
        link.lastIndex = match.index;
        const found = link.exec(source);
        if (found === null) {
            out += '\\[';
            continue;
        }
        out += visibleLink(found[1] ?? '', found[2] ?? '');
        scan.lastIndex = match.index + found[0].length;
    }
    return out;
}
/** The `[start, end)` of the code span (or fenced block) that `at` falls strictly inside, or null when `at` is not inside one. */
function spanAround(text, at) {
    const scan = new RegExp(SCAN);
    for (let match = scan.exec(text); match !== null && match.index < at; match = scan.exec(text)) {
        const end = match.index + match[0].length;
        if (match[1] !== undefined && end > at)
            return [match.index, end];
    }
    return null;
}
/** `at` moved out of a code span it would split: before the span, or after it when the span starts the text and fits in `max`. */
function outsideSpan(text, at, max) {
    const span = spanAround(text, at);
    if (span === null)
        return at;
    const [start, end] = span;
    return start > 0 ? start : end <= max ? end : at;
}
/**
 * The index to cut `text` at, at most `max`: after a line break, else a space, else `max`; moved out of a code span or fenced
 * block that the cut would split (when the span fits a piece); never inside a surrogate pair or after a lone `\`.
 */
function cutPoint(text, max) {
    const newline = text.lastIndexOf('\n', max - 1);
    const space = text.lastIndexOf(' ', max - 1);
    let at = outsideSpan(text, newline > max / 2 ? newline + 1 : space > max / 2 ? space + 1 : max, max);
    if (/[\uD800-\uDBFF]/.test(text.charAt(at - 1)))
        at -= 1;
    if (text.charAt(at - 1) === '\\')
        at -= 1;
    return Math.max(1, at);
}
/**
 * `text` in pieces of at most `max` UTF-16 units, cut at a line break or a space where there is one and outside a code span or
 * fenced block where it can be; no piece is blank. A span longer than `max` is still cut: `splitSanitized` is what makes the
 * pieces safe again.
 */
function splitSafe(text, max) {
    const pieces = [];
    let rest = text;
    while (rest.length > max) {
        const at = cutPoint(rest, max);
        const piece = rest.slice(0, at).trimEnd();
        if (piece !== '')
            pieces.push(piece);
        rest = rest.slice(at).trimStart();
    }
    if (rest.trim() !== '')
        pieces.push(rest);
    return pieces;
}
/** Rounds of re-sanitising the pieces of a split (a piece changes, grows, is cut again): a fixed point is reached in two or three. */
const MAX_SETTLE_ROUNDS = 8;
/** One round: each piece sanitised again, one that went over `max` cut again. `changed` tells whether any piece moved. */
function settleRound(pieces, max) {
    const next = [];
    let changed = false;
    for (const piece of pieces) {
        const clean = sanitizeMd(piece);
        changed = changed || clean !== piece;
        if (clean.length <= max)
            next.push(clean);
        else
            next.push(...splitSafe(clean, max));
    }
    return { next, changed };
}
/**
 * The `md` text of a chunk as messages of at most `max` units, every piece safe ON ITS OWN: cutting a sanitised text can split a
 * code span (the `[x](url)` that was code in the whole is a live masked link in the piece that lost its opening backtick), so each
 * piece goes through `sanitizeMd` again (idempotent on a piece that is safe) and one it makes longer is cut again, until no piece
 * changes. Null when that does not settle within `MAX_SETTLE_ROUNDS` (never a piece that is not safe).
 */
function splitSanitized(text, max) {
    let pieces = splitSafe(sanitizeMd(text), max);
    for (let round = 0; round < MAX_SETTLE_ROUNDS; round += 1) {
        const { next, changed } = settleRound(pieces, max);
        pieces = next;
        if (!changed)
            return pieces;
    }
    return null;
}
/** `text` cut to `max` UTF-16 units, never inside a surrogate pair or after a lone `\`; the last unit is `…`. */
function cutSafe(text, max) {
    if (text.length <= max)
        return text;
    let end = max - 1;
    if (/[\uD800-\uDBFF]/.test(text.charAt(end - 1)))
        end -= 1;
    if (text.charAt(end - 1) === '\\')
        end -= 1;
    return `${text.slice(0, end).trimEnd()}…`;
}
/** `text` cut to `max` code points (the last becomes `…`). */
function boundCodePoints(text, max) {
    const points = [...text];
    return points.length <= max ? text : `${points.slice(0, max - 1).join('')}…`;
}
/** What a person typed into a command option: line breaks normalised, control characters dropped, trimmed. */
function cleanInbound(text) {
    return text.replace(/\r\n?/g, '\n').replace(CONTROL_CHARS, '').trim();
}
