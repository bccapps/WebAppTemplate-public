"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
Object.defineProperty(exports, "classifyPush", { enumerable: true, get: function () { return classifyPush; } });
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// Response classification (RFC 8030 §5 and the push services' documented answers), on top of the framework's `classifyHttp`.
const index_js_1 = require("../../core/cjs/index.js");
/**
 * | answer | result |
 * |---|---|
 * | 2xx (201 Created, 202 Accepted) | `sent` |
 * | 404, 410 | `failed` / `permanent` / `SUBSCRIPTION_GONE`: the browser unsubscribed or cleared its data; the host deletes the subscription |
 * | 413 | `failed` / `permanent` / `PAYLOAD_TOO_LARGE` |
 * | 401, 403 | `failed` / `unauthorized` / `VAPID_REJECTED`: the push service refused OUR identity (expired or malformed token, a key other than the one the browser subscribed with); not a reason to delete the subscription |
 * | 429 | `failed` / `rateLimited` / `HTTP_429`, `retryAfterMs` from `Retry-After` |
 * | 408, 5xx, no answer | `failed` / `transient` (`retryAfterMs` from `Retry-After`) |
 * | a redirect, the net guard, a bad URL | `failed` / `permanent` (the client's code) |
 * | any other 4xx | `failed` / `permanent` / `HTTP_<status>` |
 */
function classifyPush(response, nowMs) {
    if (response.error === undefined) {
        if (response.status === 404 || response.status === 410)
            return (0, index_js_1.failedResult)('permanent', 'SUBSCRIPTION_GONE');
        if (response.status === 413)
            return (0, index_js_1.failedResult)('permanent', 'PAYLOAD_TOO_LARGE');
        if (response.status === 401 || response.status === 403)
            return (0, index_js_1.failedResult)('unauthorized', 'VAPID_REJECTED');
    }
    return (0, index_js_1.classifyHttp)(response, nowMs);
}
