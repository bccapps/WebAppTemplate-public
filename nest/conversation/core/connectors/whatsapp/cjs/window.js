"use strict";
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// The 24-hour customer-service window. WhatsApp lets a business send free-form messages (text, reply buttons) only within 24
// hours of the person's last message to it; later, only a pre-approved TEMPLATE goes out (Meta error 131047 otherwise). The
// connector keeps no conversation state, so it cannot know the window by itself: the HOST does (it stores the time of each inbound
// message, `InboundEvent.t`) and MUST give the connector a `WindowPort` (the `window` option is required). With it, a delivery to a person whose window is known to be
// closed is refused BEFORE the call (`failed/permanent/OUTSIDE_WINDOW`, no request, no cost); when it does not know (undefined),
// the message is sent and a synchronous refusal of Meta (131047) gives the same code (a fallback: Meta usually accepts such a message
// and reports 131047 later, in `statuses[]`). Either way the host's answer to
// `OUTSIDE_WINDOW` is `sendTemplate` (a template approved in Meta Business Manager), never a retry.
Object.defineProperty(exports, "__esModule", { value: true });
exports.WINDOW_MS = void 0;
Object.defineProperty(exports, "isWindowClosed", { enumerable: true, get: function () { return isWindowClosed; } });
Object.defineProperty(exports, "isWindowPort", { enumerable: true, get: function () { return isWindowPort; } });
/** 24 hours, in ms (Meta: "24 hours since the user last messaged"). */
exports.WINDOW_MS = 24 * 3_600_000;
/** True when the window is known to be closed: the last inbound message is a finite time at least 24 h before `nowMs`. */
function isWindowClosed(port, address, nowMs) {
    try {
        const last = port.lastInboundAt(address);
        return typeof last === 'number' && Number.isFinite(last) && nowMs - last >= exports.WINDOW_MS;
    }
    catch {
        return false;
    }
}
/** True for something usable as a `WindowPort` (an object with a `lastInboundAt` function). */
function isWindowPort(value) {
    return typeof value === 'object' && value !== null && typeof value.lastInboundAt === 'function';
}
