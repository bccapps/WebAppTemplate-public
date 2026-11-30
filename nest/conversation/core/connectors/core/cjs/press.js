"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
Object.defineProperty(exports, "resolvePress", { enumerable: true, get: function () { return resolvePress; } });
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// A press, from signed payload to contract input (docs/inbound.md §3: `press.cardRef` is the card the HOST resolved
// after checking the button's signature). Order: MAC and expiry (nothing read) → the host reads the card behind the
// handle and checks the channel binding (who pressed, where) → the handle is re-derived from that card and compared →
// `press { cardRef, actionIndex, action? }`. The signature never enters the core.
const buttons_js_1 = require("./buttons.js");
function refused(connector, code, tracer) {
    tracer?.emit('conv.connector.press_refused', 'warn', { channel: connector.channel, reason: code });
    return { ok: false, code };
}
/** Turns a parsed press into the contract input, or refuses it with a code. Never throws on a hostile payload. */
async function resolvePress(connector, press, deps) {
    const verdict = deps.codec.decode((0, buttons_js_1.audienceOf)(connector), press.data, deps.now);
    if (!verdict.ok)
        return refused(connector, verdict.code, deps.tracer);
    let resolved;
    try {
        resolved = await deps.resolver.resolve(verdict.handle, verdict.index, press.origin);
    }
    catch {
        resolved = undefined;
    }
    if (resolved === undefined)
        return refused(connector, 'UNKNOWN_CARD', deps.tracer);
    if (!deps.codec.matches(resolved.card, verdict.handle))
        return refused(connector, 'HANDLE_MISMATCH', deps.tracer);
    const input = resolved.action === undefined
        ? { type: 'press', cardRef: resolved.card.cardRef, actionIndex: verdict.index }
        : { type: 'press', cardRef: resolved.card.cardRef, actionIndex: verdict.index, action: resolved.action };
    return { ok: true, inbound: { ...press.envelope, input }, conversationId: resolved.card.conversationId };
}
