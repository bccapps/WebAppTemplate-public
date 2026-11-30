"use strict";
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// The text of an inbound message: bounded and cleaned, the reply fallback of older clients removed, a `!command` read.
Object.defineProperty(exports, "__esModule", { value: true });
exports.INBOUND_MAX_CHARS = void 0;
Object.defineProperty(exports, "boundText", { enumerable: true, get: function () { return boundText; } });
Object.defineProperty(exports, "stripReplyFallback", { enumerable: true, get: function () { return stripReplyFallback; } });
Object.defineProperty(exports, "commandOf", { enumerable: true, get: function () { return commandOf; } });
/** Text kept from one message (code points), like the other connectors (vx-public bounds an inbound text to 4000). */
exports.INBOUND_MAX_CHARS = 4000;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g;
const COMMAND = /^!([A-Za-z0-9_]{1,32})(?:\s+([\s\S]*))?$/;
/** The text stripped of control characters, trimmed, cut to `max` code points (the last becomes `…`). */
function boundText(text, max = exports.INBOUND_MAX_CHARS) {
    const clean = text.replace(/\r\n?/g, '\n').replace(CONTROL_CHARS, '').trim();
    const points = [...clean];
    return points.length <= max ? clean : `${points.slice(0, max - 1).join('')}…`;
}
/**
 * The body of a reply without the quoted fallback older clients put first (`> <@alice:example.org> quoted…` lines, then a blank
 * line; removed from the spec in v1.13, still sent by some clients). Only a leading block of `>` lines ended by a blank line is
 * removed: a message that merely starts with a quote of its own keeps it.
 */
function stripReplyFallback(body) {
    const lines = body.split('\n');
    const end = lines.findIndex((line) => !line.startsWith('>'));
    if (end <= 0 || lines[end] !== '')
        return body;
    return lines.slice(end + 1).join('\n');
}
/** `!name arg…` → the command (name lower case, args split on blanks); null for any other text. */
function commandOf(text) {
    const match = COMMAND.exec(text);
    if (match === null)
        return null;
    return { name: (match[1] ?? '').toLowerCase(), args: (match[2] ?? '').split(/\s+/).filter((arg) => arg !== '') };
}
