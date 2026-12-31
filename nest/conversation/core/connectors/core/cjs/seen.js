"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SEEN_TIMEOUT_MS = exports.SEEN_EMOJI = void 0;
Object.defineProperty(exports, "markEach", { enumerable: true, get: function () { return markEach; } });
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// « Read elsewhere »: the mark a bot puts on its OWN message when the person read it on another channel (`Connector.markSeen`).
// A reaction, never an edit nor a deletion: the conversation stays whole everywhere, nobody is notified, nothing becomes unread.
const delivery_js_1 = require("./delivery.js");
/** The reaction: one of those Telegram lets a bot use, and a plain emoji everywhere else (Slack names it `eyes`). */
exports.SEEN_EMOJI = '👀';
/** Deadline of one mark. */
exports.SEEN_TIMEOUT_MS = 8_000;
/** The code of a message that no longer exists: passed over, the next ones are still marked. */
const GONE = 'MESSAGE_GONE';
/** Marks each message in turn. One that is gone is passed over; any other failure stops there and is the result. */
async function markEach(refs, mark) {
    if (refs.length === 0)
        return { status: 'skipped', code: 'NOTHING_TO_MARK' };
    let marked = 0;
    for (const ref of refs) {
        const result = await mark(ref);
        if (result.status === 'sent')
            marked += 1;
        else if (result.code !== GONE)
            return result;
    }
    return marked === 0 ? (0, delivery_js_1.failedResult)('permanent', GONE) : (0, delivery_js_1.sentResult)();
}
