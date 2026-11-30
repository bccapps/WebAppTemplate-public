"use strict";
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// The port between the connector and a `signal-cli daemon`. The connector never starts a process and never opens a socket itself:
// the host (or `connectSignalTransport`, the reference implementation of this package) owns the line of communication, which is
// JSON-RPC 2.0, one JSON object per line. Two operations: `call` (one request, its response line) and `drain` (the notification
// lines the daemon pushed since the last drain: signal-cli PUSHES incoming messages as `receive` notifications, there is no
// pull call in daemon mode). Neither throws; a failure is a code.
Object.defineProperty(exports, "__esModule", { value: true });
Object.defineProperty(exports, "isSignalTransport", { enumerable: true, get: function () { return isSignalTransport; } });
/** True for an object that has the two operations (a host's own transport is checked at construction, not trusted). */
function isSignalTransport(value) {
    if (typeof value !== 'object' || value === null)
        return false;
    const candidate = value;
    return typeof candidate.call === 'function' && typeof candidate.drain === 'function';
}
