"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
Object.defineProperty(exports, "failureResult", { enumerable: true, get: function () { return failureResult; } });
const index_js_1 = require("../../core/cjs/index.js");
/** The class of each kind that is not a rate limit, a bad token or a transient failure: the target (or the call) is wrong, retrying cannot help. */
const PERMANENT_KINDS = new Set([
    'CANNOT_DM_USER', 'MISSING_ACCESS', 'NO_PERMISSION', 'FORBIDDEN', 'CHANNEL_NOT_FOUND', 'MESSAGE_GONE', 'USER_NOT_FOUND',
    'INTERACTION_EXPIRED', 'NOT_FOUND', 'NO_TEXT', 'BAD_PAYLOAD', 'BAD_RECIPIENT', 'MESSAGE_LOCKED',
    'SERVER_NOT_FOUND', 'SERVER_FULL', 'NOT_IN_VOICE',
]);
/** The most a wait is ever bounded to (the core's own bound: an hour). */
const MAX_WAIT_MS = 3_600_000;
const DECIMAL_SECONDS = /^\d{1,7}(?:\.\d{1,9})?$/;
/** `Retry-After`: seconds (whole or decimal) or an HTTP date read against the connector's clock, in ms, rounded up, bounded; else undefined. */
function headerWaitMs(header, nowMs) {
    const text = header?.trim();
    if (text === undefined || !DECIMAL_SECONDS.test(text))
        return (0, index_js_1.retryAfterMsOf)(header, nowMs);
    return Math.min(Math.ceil(Number(text) * 1000), MAX_WAIT_MS);
}
/** The wait of a 429: the body's `retry_after` (a float in seconds, the exact one) when it has one, else the `Retry-After` header. */
function waitOf(failure, nowMs) {
    const { retryAfterSeconds: seconds } = failure;
    if (seconds === undefined)
        return headerWaitMs(failure.retryAfterHeader, nowMs);
    return Math.min(Math.ceil(Number((seconds * 1000).toFixed(3))), MAX_WAIT_MS);
}
/**
 * The delivery result of a failed call: 429 `rateLimited` (+ `retryAfterMs`), 401 on the bot's own credentials `unauthorized`
 * `TOKEN_INVALID` (every channel stops), 403 and the other 4xx `permanent` with the cause as code (a user who closed their DMs, a
 * channel the bot cannot see: THAT target is unreachable, the bot is fine; never `unauthorized`, the lesson of Telegram's 403),
 * 5xx and no answer `transient` (with `Retry-After` when sent). `nowMs` is the connector's clock (an HTTP-date `Retry-After`).
 */
function failureResult(failure, nowMs) {
    if (failure.transport !== undefined)
        return (0, index_js_1.classifyHttp)({ status: 0, body: '', headers: {}, error: failure.transport }, nowMs);
    if (failure.kind === 'RATE_LIMITED')
        return (0, index_js_1.failedResult)('rateLimited', 'RATE_LIMITED', waitOf(failure, nowMs));
    if (failure.kind === 'TOKEN_INVALID')
        return (0, index_js_1.failedResult)('unauthorized', 'TOKEN_INVALID');
    if (failure.kind === 'UNAVAILABLE')
        return (0, index_js_1.failedResult)('transient', `HTTP_${failure.status}`, headerWaitMs(failure.retryAfterHeader, nowMs));
    if (PERMANENT_KINDS.has(failure.kind))
        return (0, index_js_1.failedResult)('permanent', failure.kind);
    return (0, index_js_1.failedResult)('permanent', `HTTP_${failure.status}`);
}
