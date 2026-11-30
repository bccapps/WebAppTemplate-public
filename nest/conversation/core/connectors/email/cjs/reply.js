"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.INBOUND_MAX_CHARS = void 0;
Object.defineProperty(exports, "boundMailText", { enumerable: true, get: function () { return boundMailText; } });
Object.defineProperty(exports, "stripQuotedReply", { enumerable: true, get: function () { return stripQuotedReply; } });
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// What a person wrote in a reply, without the history under it: the text above the first reply marker (fr / en
// « On … wrote: », « Le … a écrit : », « -----Original Message----- », an Outlook From / Sent block), without `>` quoted
// lines and without the signature (`-- `, « Sent from my … »). A bottom-posted answer (the marker, a quote, then the
// answer) is kept when nothing precedes the marker. The text is hostile input (RB3 N13 F1: a mail of blanks made the
// old `[-_ ]{2,}\s*…\s*[-_ ]{2,}` marker backtrack quadratically), so three defences, each enough to bound the work:
//  - `boundMailText` first: cut to `INBOUND_MAX_CHARS` (64 Ki UTF-16 units: a reply is a few paragraphs, and the core
//    already caps the whole webhook body at 1 MiB), control and bidi characters dropped (as Telegram's `boundText`);
//  - a line longer than `MAX_MARKER_LINE` (300) is never tested as a marker (no real marker is that long);
//  - no marker pattern has two adjacent quantifiers that can match the same character (`[-_]{2,}[ ]*…[ ]*[-_]{2,}`:
//    the dashes and the blanks are disjoint), and each is anchored: linear on any text.
const WROTE = /^(?:On\s.{3,300}?\swrote:|Le\s.{3,300}?\s(?:a|ont)\s[ée]crit\s?:)\s*$/i;
const ORIGINAL = /^[-_]{2,}[ ]*(?:Original Message|Message d['’]origine|Message original|Forwarded message|Message transféré)[ ]*[-_]{2,}$/i;
const HEADER_FROM = /^(?:From|De)\s?:\s*\S/i;
const HEADER_SENT = /^(?:Sent|Date|Envoy[ée]e?(?: le)?)\s?:\s*\S/i;
const SIGNATURE = /^(?:--|—)\s?$|^(?:Sent from my |Envoyé de mon |Envoyé à partir de |Get Outlook for )/i;
const QUOTED = /^\s*>/;
const RULE = /^[\s_=-]*$/;
const WRAP_LINES = 3;
const HEADER_WINDOW = 6;
/** Characters of a reply kept (UTF-16 units): what follows is cut before anything is parsed. */
exports.INBOUND_MAX_CHARS = 64 * 1024;
const MAX_MARKER_LINE = 300;
// Controls but TAB and LF (CR is folded to LF first), the Unicode line / paragraph separators and the bidi controls.
// eslint-disable-next-line no-control-regex
const DROPPED = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u061C\u200E\u200F\u2028\u2029\u202A-\u202E\u2066-\u2069]/g;
/** `raw` cut to `INBOUND_MAX_CHARS`, line ends folded to LF, control and bidi characters gone. Linear. */
function boundMailText(raw) {
    let cut = raw.length > exports.INBOUND_MAX_CHARS ? raw.slice(0, exports.INBOUND_MAX_CHARS) : raw;
    const last = cut.charCodeAt(cut.length - 1);
    if (last >= 0xd800 && last <= 0xdbff)
        cut = cut.slice(0, -1);
    return cut.replace(/\r\n?/g, '\n').replace(DROPPED, '');
}
const isLong = (line) => (line ?? '').length > MAX_MARKER_LINE;
function wroteAt(lines, index) {
    if (isLong(lines[index]) || !/^(?:On|Le)\s/i.test(lines[index] ?? ''))
        return 0;
    for (let span = 1; span <= WRAP_LINES && index + span <= lines.length; span += 1) {
        if (isLong(lines[index + span - 1]))
            return 0;
        if (WROTE.test(lines.slice(index, index + span).map((line) => line.trim()).join(' ')))
            return span;
    }
    return 0;
}
function headerBlockAt(lines, index) {
    if (isLong(lines[index]) || !HEADER_FROM.test(lines[index] ?? ''))
        return false;
    return lines.slice(index + 1, index + 1 + HEADER_WINDOW).some((line) => !isLong(line) && HEADER_SENT.test(line));
}
/** The first reply marker of the text: where the history begins. */
function firstMarker(lines) {
    for (let index = 0; index < lines.length; index += 1) {
        const line = (lines[index] ?? '').trim();
        const span = wroteAt(lines, index);
        if (span > 0)
            return { index, lines: span, kind: 'intro' };
        if ((line.length <= MAX_MARKER_LINE && ORIGINAL.test(line)) || headerBlockAt(lines, index))
            return { index, lines: 1, kind: 'boundary' };
    }
    return null;
}
/** The lines without `>` quotes, up to the signature, trimmed of the blank lines around them (and of a trailing rule). */
function unquoted(lines) {
    const kept = [];
    for (const line of lines) {
        if (SIGNATURE.test(line.trim()))
            break;
        if (!QUOTED.test(line))
            kept.push(line.trimEnd());
    }
    while (kept.length > 0 && RULE.test(kept[kept.length - 1] ?? ''))
        kept.pop();
    return kept.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
/** The new text of a reply e-mail (empty when the person wrote nothing above the history). */
function stripQuotedReply(raw) {
    const lines = boundMailText(raw).split('\n');
    const marker = firstMarker(lines);
    if (marker === null)
        return unquoted(lines);
    const top = unquoted(lines.slice(0, marker.index));
    if (top !== '' || marker.kind === 'boundary')
        return top;
    return unquoted(lines.slice(marker.index + marker.lines));
}
