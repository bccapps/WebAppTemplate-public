"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
Object.defineProperty(exports, "failureResult", { enumerable: true, get: function () { return failureResult; } });
const index_js_1 = require("../../core/cjs/index.js");
/** The class and the code of each kind (RATE_LIMITED is handled apart: it carries the wait). */
const KIND_RESULTS = {
    TOKEN_INVALID: ['unauthorized', 'TOKEN_INVALID'],
    CHANNEL_NOT_FOUND: ['permanent', 'CHANNEL_NOT_FOUND'],
    USER_NOT_FOUND: ['permanent', 'USER_NOT_FOUND'],
    NOT_IN_CHANNEL: ['permanent', 'NOT_IN_CHANNEL'],
    CHANNEL_ARCHIVED: ['permanent', 'CHANNEL_ARCHIVED'],
    MESSAGE_GONE: ['permanent', 'MESSAGE_GONE'],
    MESSAGE_LOCKED: ['permanent', 'MESSAGE_LOCKED'],
    EDIT_WINDOW_CLOSED: ['permanent', 'EDIT_WINDOW_CLOSED'],
    TEXT_TOO_LONG: ['permanent', 'TEXT_TOO_LONG'],
    BAD_BLOCKS: ['permanent', 'BAD_BLOCKS'],
    NO_TEXT: ['permanent', 'NO_TEXT'],
    MISSING_SCOPE: ['permanent', 'MISSING_SCOPE'],
    NO_PERMISSION: ['permanent', 'NO_PERMISSION'],
    FILE_GONE: ['permanent', 'FILE_GONE'],
    UNAVAILABLE: ['transient', 'SLACK_UNAVAILABLE'],
};
/**
 * The delivery result of a failed call: HTTP 429 or `ratelimited` `rateLimited` (+ `retryAfterMs` from `Retry-After`, bounded to
 * an hour), `invalid_auth` / `token_revoked` / `account_inactive`… `unauthorized` `TOKEN_INVALID` (the bot's own credentials: every
 * channel stops), `channel_not_found` / `not_in_channel` / `msg_too_long` / `invalid_blocks`… `permanent` (retrying the same
 * delivery cannot help; THAT target is unreachable, the bot is fine), `fatal_error` / `internal_error` / 5xx / no answer
 * `transient` (with `Retry-After` when sent), any other `error` word `permanent` `SLACK_ERROR`.
 */
function failureResult(failure) {
    if (failure.transport !== undefined)
        return (0, index_js_1.classifyHttp)({ status: 0, body: '', headers: {}, error: failure.transport }, 0);
    if (failure.kind === 'RATE_LIMITED')
        return (0, index_js_1.failedResult)('rateLimited', 'RATE_LIMITED', (0, index_js_1.retryAfterMsOf)(failure.retryAfterHeader, 0));
    const mapped = KIND_RESULTS[failure.kind];
    if (mapped !== undefined)
        return (0, index_js_1.failedResult)(mapped[0], mapped[1]);
    if (failure.status === 200)
        return (0, index_js_1.failedResult)('permanent', 'SLACK_ERROR');
    const transient = failure.status >= 500 || failure.status === 408 || failure.status === 0;
    return transient ? (0, index_js_1.failedResult)('transient', `HTTP_${failure.status}`, (0, index_js_1.retryAfterMsOf)(failure.retryAfterHeader, 0)) : (0, index_js_1.failedResult)('permanent', `HTTP_${failure.status}`);
}
