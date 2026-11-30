"use strict";
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// WhatsApp's text formatting and what comes in and goes out. A text message is read by the client with a small markup: `*bold*`,
// `_italic_`, `~strike~`, `` `mono` ``, ```` ```block``` ``` and a `> ` quote at the start of a line (to be confirmed on Meta's
// FAQ: the Cloud API reference does not describe it). There is no escape character and no mention in a 1:1 chat. So a text
// that goes out could be restyled by whoever wrote it (`do ~NOT~ approve`, a fake quote block). Choice: every marker character is
// replaced by a LOOK-ALIKE that is not a marker (`*` -> U+2217, `_` -> U+02CD, `~` -> U+223C, `` ` `` -> U+02CB, a leading `>` ->
// U+203A), one UTF-16 unit for one, so the text keeps its length (the 4096 / 1024 limits hold after the change: sanitising
// never forces a second split) and nothing can pair. A URL keeps its characters (an underscore or a tilde is part of its
// address; the marker characters stuck to its end, and those that could pair inside the addresses of the text, are replaced).
// Zero-width tricks are NOT used: whether a marker next to a zero-width character still formats is unknown, so zero-width characters
// are dropped. U+200B, U+2060 and U+FEFF everywhere (no emoji, no script needs them; they only hide where a link goes and decide where
// it ends). The joiners U+200C / U+200D only OUTSIDE the addresses (lot N0c, RB3 L1): a ZWJ holds a composed emoji together (a family,
// a flag with a skin tone) and a ZWNJ is a letter of Persian and other scripts, so a global drop broke both; but inside or next to an
// address token (`https?://...`, `www....`, a bare domain such as `paypal.com.evil.example`) they are dropped too.
// Control and bidirectional override characters are dropped everywhere (they reorder or hide text).
// The same function cleans the text of a notice, a button title and a template parameter.
Object.defineProperty(exports, "__esModule", { value: true });
Object.defineProperty(exports, "dropControls", { enumerable: true, get: function () { return dropControls; } });
Object.defineProperty(exports, "dropJoinersNearLinks", { enumerable: true, get: function () { return dropJoinersNearLinks; } });
Object.defineProperty(exports, "neutralizeMarkup", { enumerable: true, get: function () { return neutralizeMarkup; } });
Object.defineProperty(exports, "cutSafe", { enumerable: true, get: function () { return cutSafe; } });
Object.defineProperty(exports, "boundCodePoints", { enumerable: true, get: function () { return boundCodePoints; } });
Object.defineProperty(exports, "splitTail", { enumerable: true, get: function () { return splitTail; } });
const MARKS = { '*': '\u2217', _: '\u02CD', '~': '\u223C', '`': '\u02CB' };
const MARK_CHARS = /[*_~`]/g;
// A URL run starts at a non-word boundary (`xhttps://` is not one) and ends at a blank or at any format character (Cf: zero-width
// joiners, soft hyphen, invisible operators...): what follows such a character is not part of the address.
const URL_RUN = /(?<!\w)https?:\/\/[^\s\p{Cf}]+/gu;
const WORD_CHAR = /[\p{L}\p{N}]/u;
const QUOTE_START = /^([ \t]*)(>+)/gm;
// Controls except tab and newline, bidi marks and overrides (U+061C, U+200E-F, U+202A-E, U+2066-9), line and paragraph separators, and
// the zero-width characters that no script needs: U+200B, U+2060, U+FEFF.
// eslint-disable-next-line no-control-regex
const DROPPED = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u061C\u200B\u200E\u200F\u2028\u2029\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g;
// The joiners (ZWNJ, ZWJ): dropped only in an address token. A token is a run of non-blank characters; it is an address when, once
// its joiners are gone, it holds `http(s)://`, a `www.` label, or a dotted name with a letter (`paypal.com.evil.example`). Every
// pattern is a fixed-width look at a few characters, so a token costs a linear pass: no run of joiners can make it quadratic.
const JOINER = /[\u200C\u200D]/;
const JOINERS = /[\u200C\u200D]/g;
const TOKEN = /\S+/g;
const SCHEME = /https?:\/\//i;
const WWW_LABEL = /(?<![\p{L}\p{N}])www\./iu;
const DOTTED = /[\p{L}\p{N}-]\.[\p{L}\p{N}]/u;
const LETTER = /\p{L}/u;
const lookAlike = (mark) => MARKS[mark] ?? mark;
const markLooksLike = (text) => text.replace(MARK_CHARS, lookAlike);
/** Where the address proper ends in a URL run: the markers stuck to its end (`https://a/b_c*`) are not part of it. */
function addressEnd(url) {
    let end = url.length;
    while (end > 8 && url.charAt(end - 1) in MARKS)
        end -= 1;
    return end;
}
/** True when the marker at `at` has a word character on both sides (`snake_case`): it cannot open or close a span, at an edge it could. */
const isEdge = (text, at) => !(WORD_CHAR.test(text.charAt(at - 1)) && WORD_CHAR.test(text.charAt(at + 1)));
/**
 * The marker characters that must change inside the addresses of a text: those with a partner (two or more) of which one is at a
 * word edge, so a pair could format (`/_secret_.`). A character only found inside words (`my_file_name.pdf`) or once (unpaired,
 * nothing to pair with: every marker outside an address is already a look-alike) stays: it is part of the link.
 */
function pairedMarks(addresses) {
    const total = new Map();
    const edges = new Map();
    for (const address of addresses) {
        for (let at = 0; at < address.length; at += 1) {
            const mark = address.charAt(at);
            if (!(mark in MARKS))
                continue;
            total.set(mark, (total.get(mark) ?? 0) + 1);
            if (isEdge(address, at))
                edges.set(mark, (edges.get(mark) ?? 0) + 1);
        }
    }
    return new Set([...total].filter(([mark, count]) => count > 1 && (edges.get(mark) ?? 0) > 0).map(([mark]) => mark));
}
/** `text` with the control, bidirectional and U+200B / U+2060 / U+FEFF characters dropped (newlines and tabs kept); the joiners U+200C / U+200D stay. */
function dropControls(text) {
    return text.replace(DROPPED, '');
}
/** True when `token` (joiners already removed) looks like an address: a scheme, a `www.` label, or a dotted name that holds a letter. */
const isAddressToken = (token) => SCHEME.test(token) || WWW_LABEL.test(token) || (DOTTED.test(token) && LETTER.test(token));
/** `text` with the joiners U+200C / U+200D dropped inside or next to an address token, and kept everywhere else (a ZWJ emoji, a Persian ZWNJ). */
function dropJoinersNearLinks(text) {
    return text.replace(TOKEN, (token) => {
        if (!JOINER.test(token))
            return token;
        const bare = token.replace(JOINERS, '');
        return isAddressToken(bare) ? bare : token;
    });
}
/**
 * Text that no WhatsApp marker can restyle: controls dropped, every marker character a look-alike, a leading `>` of a line a
 * look-alike. The characters of an address are kept (an underscore or a tilde is part of a link) except the markers stuck to its
 * end and those that could pair inside the addresses of the text (`pairedMarks`). Same length as the input unless controls (or the
 * zero-width characters) were dropped. Linear: every pass is a single scan (the joiner pass looks at one blank-free token at a time, with fixed-width patterns).
 */
function neutralizeMarkup(text) {
    const quoted = dropJoinersNearLinks(dropControls(text)).replace(QUOTE_START, (_all, space, run) => `${space}${'\u203A'.repeat(run.length)}`);
    const runs = [...quoted.matchAll(URL_RUN)].map((found) => ({ at: found.index, url: found[0], end: addressEnd(found[0]) }));
    const paired = pairedMarks(runs.map(({ url, end }) => url.slice(0, end)));
    let out = '';
    let last = 0;
    for (const { at, url, end } of runs) {
        const address = url.slice(0, end).replace(MARK_CHARS, (mark) => (paired.has(mark) ? lookAlike(mark) : mark));
        out += markLooksLike(quoted.slice(last, at)) + address + markLooksLike(url.slice(end));
        last = at + url.length;
    }
    return out + markLooksLike(quoted.slice(last));
}
/** `text` cut to `max` UTF-16 units, never inside a surrogate pair; the last unit is `…`. */
function cutSafe(text, max) {
    if (text.length <= max)
        return text;
    let end = max - 1;
    if (/[\uD800-\uDBFF]/.test(text.charAt(end - 1)))
        end -= 1;
    return `${text.slice(0, end).trimEnd()}…`;
}
/** `text` cut to `max` code points (the last becomes `…`). */
function boundCodePoints(text, max) {
    const points = [...text];
    return points.length <= max ? text : `${points.slice(0, max - 1).join('')}…`;
}
/** The tail of `text` after the last `separator`, when it fits `max` and is not blank; else null. */
function tailAfter(text, separator, max) {
    const at = text.lastIndexOf(separator);
    if (at < 0)
        return null;
    const tail = text.slice(at + separator.length);
    return tail.trim() !== '' && tail.length <= max && text.slice(0, at).trim() !== '' ? at + separator.length : null;
}
/** Where to cut so the tail fits `max`: the last paragraph, else the last line, else the first space that leaves a tail of at most `max`, else the exact point. */
function cutPoint(text, max) {
    const byBreak = tailAfter(text, '\n\n', max) ?? tailAfter(text, '\n', max);
    if (byBreak !== null)
        return byBreak;
    const start = text.length - max;
    const space = text.indexOf(' ', start);
    if (space >= 0 && space < text.length - 1)
        return space + 1;
    return /[\uDC00-\uDFFF]/.test(text.charAt(start)) ? start + 1 : start;
}
/**
 * `[head, tail]` of a text whose tail fits `max` units and where nothing is lost (head + tail are the text, blanks at the cut
 * aside): the buttons of an interactive message carry a body of 1024 units, the text before it goes as its own message.
 */
function splitTail(text, max) {
    const at = cutPoint(text, max);
    return [text.slice(0, at).trimEnd(), text.slice(at).trimStart()];
}
