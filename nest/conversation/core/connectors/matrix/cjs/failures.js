"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isTokenRefused = void 0;
Object.defineProperty(exports, "retryAfterOf", { enumerable: true, get: function () { return retryAfterOf; } });
Object.defineProperty(exports, "failureResult", { enumerable: true, get: function () { return failureResult; } });
Object.defineProperty(exports, "isTransient", { enumerable: true, get: function () { return isTransient; } });
Object.defineProperty(exports, "pollCodeOf", { enumerable: true, get: function () { return pollCodeOf; } });
Object.defineProperty(exports, "backoffMs", { enumerable: true, get: function () { return backoffMs; } });
const index_js_1 = require("../../core/cjs/index.js");
const BACKOFF_BASE_MS = 5_000;
const BACKOFF_MAX_MS = 15 * 60_000;
const TOKEN_ERRCODES = new Set(['M_UNKNOWN_TOKEN', 'M_MISSING_TOKEN']);
/** The wait a failure asks for: the `Retry-After` header first (the spec's way since v1.10), else the body's `retry_after_ms`. */
function retryAfterOf(failure, nowMs) {
    return (0, index_js_1.retryAfterMsOf)(failure.retryAfterHeader, nowMs) ?? failure.retryAfterMs;
}
const isRateLimit = (f) => f.status === 429 || f.errcode === 'M_LIMIT_EXCEEDED';
const isTokenRefused = (f) => f.status === 401 || (f.errcode !== null && TOKEN_ERRCODES.has(f.errcode));
Object.defineProperty(exports, "isTokenRefused", { enumerable: true, get: function () { return isTokenRefused; } });
/** The class and code of a 4xx that names its cause; null for the others. */
function knownCause(f) {
    if (f.errcode === 'M_CONSENT_NOT_GIVEN')
        return (0, index_js_1.failedResult)('unauthorized', 'CONSENT_REQUIRED');
    if (f.errcode === 'M_FORBIDDEN' || f.status === 403)
        return (0, index_js_1.failedResult)('permanent', 'ROOM_FORBIDDEN');
    if (f.errcode === 'M_NOT_FOUND' || f.status === 404)
        return (0, index_js_1.failedResult)('permanent', 'NOT_FOUND');
    if (f.errcode === 'M_TOO_LARGE' || f.status === 413)
        return (0, index_js_1.failedResult)('permanent', 'TEXT_TOO_LONG');
    if (f.errcode === 'M_BAD_JSON' || f.errcode === 'M_NOT_JSON')
        return (0, index_js_1.failedResult)('permanent', 'BAD_REQUEST');
    return null;
}
/**
 * The delivery result of a failed call: 429 / `M_LIMIT_EXCEEDED` `rateLimited` (+ `retryAfterMs`); 401, `M_UNKNOWN_TOKEN`,
 * `M_MISSING_TOKEN` `unauthorized` `TOKEN_INVALID` (the bot's credentials: every room stops); `M_FORBIDDEN` / 403
 * `permanent` `ROOM_FORBIDDEN` (THAT room refuses the bot — kicked, banned, not joined —, never `unauthorized`, which would stop
 * every room); 404 `NOT_FOUND`, 413 `TEXT_TOO_LONG`; other 4xx `permanent` `HTTP_<status>`; 5xx, 408 and no answer `transient`.
 */
function failureResult(failure, nowMs) {
    if (failure.transport !== undefined)
        return (0, index_js_1.classifyHttp)({ status: 0, body: '', headers: {}, error: failure.transport }, nowMs);
    if (isRateLimit(failure))
        return (0, index_js_1.failedResult)('rateLimited', 'RATE_LIMITED', retryAfterOf(failure, nowMs));
    if ((0, exports.isTokenRefused)(failure))
        return (0, index_js_1.failedResult)('unauthorized', 'TOKEN_INVALID');
    if (failure.status >= 500 || failure.status === 408)
        return (0, index_js_1.failedResult)('transient', 'HOMESERVER_ERROR', retryAfterOf(failure, nowMs));
    return knownCause(failure) ?? (0, index_js_1.failedResult)('permanent', `HTTP_${failure.status}`);
}
/** True when a failure will pass by itself (a retry of the same call may succeed): no answer, 429, 5xx, 408. */
function isTransient(failure) {
    return failure.transport !== undefined ? failureResult(failure, 0).failure === 'transient' : isRateLimit(failure) || failure.status >= 500 || failure.status === 408;
}
/** The state code of a failed poll (what a settings page shows next to the channel): no secret, no text. */
function pollCodeOf(failure) {
    if (failure.transport !== undefined)
        return failure.transport;
    if ((0, exports.isTokenRefused)(failure))
        return 'TOKEN_INVALID';
    if (isRateLimit(failure))
        return 'RATE_LIMITED';
    if (failure.errcode === 'M_CONSENT_NOT_GIVEN')
        return 'CONSENT_REQUIRED';
    return failure.status >= 500 ? 'HOMESERVER_UNAVAILABLE' : `HTTP_${failure.status}`;
}
/** The wait after `failures` failed polls in a row: 5 s, 10 s, 20 s… up to 15 minutes; never 0 (no tight loop on an error). */
function backoffMs(failures) {
    const exponent = Math.max(0, Math.min(failures, 20) - 1);
    return Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** exponent);
}
