"use strict";
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// Plain text in and out. Signal renders a message body literally: styles (bold, italic, spoiler, monospace...) exist only as
// separate ranges (`textStyle` of a send, `textStyles` of a received message) that this connector NEVER sends nor reads, and
// mentions only as ranges that replace characters by U+FFFC; so there is no marker to neutralise in the text itself (to be
// confirmed on a real daemon: that signal-cli does not interpret markup in the `message` parameter). What is dropped from every
// text, in and out, is what reorders, hides or fakes content: control characters (but not \n and \t), bidirectional marks and
// overrides, line and paragraph separators and the object replacement character U+FFFC (the placeholder of a mention range).
// Zero-width joiners stay: emoji sequences need them.
Object.defineProperty(exports, "__esModule", { value: true });
exports.INBOUND_MAX_CHARS = void 0;
Object.defineProperty(exports, "dropControls", { enumerable: true, get: function () { return dropControls; } });
Object.defineProperty(exports, "boundCodePoints", { enumerable: true, get: function () { return boundCodePoints; } });
Object.defineProperty(exports, "boundText", { enumerable: true, get: function () { return boundText; } });
Object.defineProperty(exports, "commandOf", { enumerable: true, get: function () { return commandOf; } });
const DROPPED_RANGES = [
    [0x00, 0x08], [0x0b, 0x1f], [0x7f, 0x9f], [0x61c, 0x61c], [0x200e, 0x200f], [0x2028, 0x2029], [0x202a, 0x202e], [0x2066, 0x2069], [0xfffc, 0xfffc],
];
const DROPPED = new RegExp(`[${DROPPED_RANGES.map(([from, to]) => `${String.fromCodePoint(from)}-${String.fromCodePoint(to)}`).join('')}]`, 'g');
/** `text` with the control, bidirectional and placeholder characters dropped (newlines and tabs kept). */
function dropControls(text) {
    return text.replace(DROPPED, '');
}
/** `text` cut to `max` code points (the last becomes `…`). */
function boundCodePoints(text, max) {
    const points = [...text];
    return points.length <= max ? text : `${points.slice(0, max - 1).join('')}…`;
}
/** Text kept from one inbound message (code points), like the other connectors (vx-public bounds an inbound text to 4000). */
exports.INBOUND_MAX_CHARS = 4000;
/** The text of an inbound message: controls dropped, line ends unified, trimmed, bounded (`…` last); empty when nothing is left. */
function boundText(text) {
    return boundCodePoints(dropControls(text).replace(/\r\n?/g, '\n').trim(), exports.INBOUND_MAX_CHARS);
}
/** `/name arg…` → the command (name lower case, args split on blanks, never traced); null for any other text. */
function commandOf(text) {
    const match = /^\/([A-Za-z][A-Za-z0-9_]{0,31})(?:\s+([\s\S]*))?$/.exec(text);
    if (match === null)
        return null;
    return { name: (match[1] ?? '').toLowerCase(), args: (match[2] ?? '').split(/\s+/).filter((arg) => arg !== '') };
}
