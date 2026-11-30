"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
Object.defineProperty(exports, "failureResult", { enumerable: true, get: function () { return failureResult; } });
Object.defineProperty(exports, "pollCodeOf", { enumerable: true, get: function () { return pollCodeOf; } });
Object.defineProperty(exports, "backoffMs", { enumerable: true, get: function () { return backoffMs; } });
Object.defineProperty(exports, "pollDelayMs", { enumerable: true, get: function () { return pollDelayMs; } });
Object.defineProperty(exports, "downloadFailureResult", { enumerable: true, get: function () { return downloadFailureResult; } });
const index_js_1 = require("../../core/cjs/index.js");
const MAX_RETRY_AFTER_MS = 3_600_000;
const BACKOFF_BASE_MS = 5_000;
const BACKOFF_MAX_MS = 15 * 60_000;
/** Kinds that mean the same thing whatever the call: the failure class and the code. */
const KIND_RESULTS = {
    TOKEN_INVALID: ['unauthorized', 'TOKEN_INVALID'],
    BOT_BLOCKED: ['permanent', 'BOT_BLOCKED'],
    WEBHOOK_SET: ['permanent', 'WEBHOOK_SET'],
    MESSAGE_GONE: ['permanent', 'MESSAGE_GONE'],
    CANNOT_DELETE: ['permanent', 'CANNOT_DELETE'],
    CHAT_NOT_FOUND: ['permanent', 'CHAT_NOT_FOUND'],
    CHAT_MIGRATED: ['permanent', 'CHAT_MIGRATED'],
    BAD_MARKUP: ['permanent', 'BAD_MARKUP'],
    BAD_KEYBOARD: ['permanent', 'BAD_KEYBOARD'],
    TEXT_TOO_LONG: ['permanent', 'TEXT_TOO_LONG'],
    QUERY_EXPIRED: ['permanent', 'QUERY_EXPIRED'],
    NOT_MODIFIED: ['permanent', 'NOT_MODIFIED'],
    FILE_TOO_BIG: ['permanent', 'FILE_TOO_LARGE'],
    BAD_FILE_REF: ['permanent', 'BAD_FILE_REF'],
    BAD_FILE: ['permanent', 'BAD_FILE'],
};
/** The wait a 429 asks for, ms, bounded to an hour: `parameters.retry_after` first, else the `Retry-After` header. */
function retryAfterMs(failure) {
    const seconds = failure.retryAfterSec ?? (failure.retryAfterHeader !== undefined && /^\d{1,7}$/.test(failure.retryAfterHeader.trim()) ? Number(failure.retryAfterHeader.trim()) : undefined);
    return seconds === undefined ? undefined : Math.min(Math.max(0, Math.round(seconds * 1000)), MAX_RETRY_AFTER_MS);
}
/**
 * The delivery result of a failed call: 429 `rateLimited` (+ `retryAfterMs`), 401 / 404 `unauthorized` `TOKEN_INVALID`,
 * 403 `permanent` `BOT_BLOCKED` (the person blocked the bot, or it was removed: THAT chat is unreachable, the bot's own
 * credentials are fine, so never `unauthorized`, which would stop every chat of the bot), other 4xx
 * `permanent` (with a code when the description names a known cause, else `HTTP_<status>`), 5xx and no answer `transient`.
 */
function failureResult(failure) {
    if (failure.transport !== undefined)
        return (0, index_js_1.classifyHttp)({ status: 0, body: '', headers: {}, error: failure.transport }, 0);
    if (failure.kind === 'RATE_LIMITED')
        return (0, index_js_1.failedResult)('rateLimited', 'RATE_LIMITED', retryAfterMs(failure));
    const mapped = KIND_RESULTS[failure.kind];
    if (mapped !== undefined)
        return (0, index_js_1.failedResult)(mapped[0], mapped[1]);
    const code = `HTTP_${failure.status}`;
    return (0, index_js_1.failedResult)(failure.status >= 500 || failure.status === 408 || failure.status === 0 ? 'transient' : 'permanent', code);
}
/** The state code of a failed poll (what a settings page shows next to the channel): no secret, no text. */
function pollCodeOf(failure) {
    if (failure.transport !== undefined)
        return failure.transport;
    if (failure.status === 409)
        return 'WEBHOOK_SET';
    if (failure.status === 401 || failure.status === 404)
        return 'TOKEN_INVALID';
    if (failure.status === 429)
        return 'RATE_LIMITED';
    return failure.status >= 500 ? 'TELEGRAM_UNAVAILABLE' : `HTTP_${failure.status}`;
}
/** The wait after `failures` failed polls in a row: 5 s, 10 s, 20 s… up to 15 minutes; never 0 (no tight loop on an error). */
function backoffMs(failures) {
    const exponent = Math.max(0, Math.min(failures, 20) - 1);
    return Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** exponent);
}
/** The wait a failed poll asks for: the backoff, or Telegram's own `retry_after` when it is longer. */
function pollDelayMs(failures, failure) {
    const asked = failure === undefined ? 0 : (retryAfterMs(failure) ?? 0);
    return Math.max(backoffMs(failures), asked);
}
/**
 * The result of a file download that did not give bytes. Not `failureResult`: on this endpoint a 400 / 403 / 404 means THE FILE is gone
 * or not reachable (expired path, removed), not that the bot's token is wrong; 401 is the token, 429 a wait, 5xx and no answer
 * transient, a body past the bound `FILE_TOO_LARGE` (permanent: asking again gets the same file), a client that returned no
 * bytes `BINARY_UNSUPPORTED` (an adapter that cannot carry them), a path that is not a Telegram file path `BAD_FILE_PATH`.
 */
function downloadFailureResult(outcome) {
    if (outcome.reason === 'BAD_PATH')
        return (0, index_js_1.failedResult)('permanent', 'BAD_FILE_PATH');
    if (outcome.reason === 'NO_BYTES')
        return (0, index_js_1.failedResult)('permanent', 'BINARY_UNSUPPORTED');
    if (outcome.transport === 'BODY_TOO_LARGE')
        return (0, index_js_1.failedResult)('permanent', 'FILE_TOO_LARGE');
    if (outcome.transport !== undefined)
        return (0, index_js_1.classifyHttp)({ status: 0, body: '', headers: {}, error: outcome.transport }, 0);
    const { status } = outcome;
    if (status === 401)
        return (0, index_js_1.failedResult)('unauthorized', 'TOKEN_INVALID');
    if (status === 400 || status === 403 || status === 404)
        return (0, index_js_1.failedResult)('permanent', 'FILE_GONE');
    if (status === 429)
        return (0, index_js_1.failedResult)('rateLimited', 'RATE_LIMITED', retryAfterMs({ ok: false, status, kind: 'RATE_LIMITED', ...(outcome.retryAfterHeader === undefined ? {} : { retryAfterHeader: outcome.retryAfterHeader }) }));
    return (0, index_js_1.failedResult)(status >= 500 || status === 408 ? 'transient' : 'permanent', `HTTP_${status}`);
}
