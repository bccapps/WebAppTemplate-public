"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.UNTRUSTED_IDENTITY = exports.PROOF_REQUIRED = exports.SEND_UNCONFIRMED = void 0;
Object.defineProperty(exports, "interpretSendReply", { enumerable: true, get: function () { return interpretSendReply; } });
Object.defineProperty(exports, "pollCodeOf", { enumerable: true, get: function () { return pollCodeOf; } });
Object.defineProperty(exports, "backoffMs", { enumerable: true, get: function () { return backoffMs; } });
const index_js_1 = require("../../core/cjs/index.js");
const ids_js_1 = require("./ids.js");
/** The transient code of a send whose outcome is unknown: no answer, a lost connection, an answer that cannot be read. A relaunch may duplicate it. */
exports.SEND_UNCONFIRMED = 'SEND_UNCONFIRMED';
/** The code of a captcha challenge (`proof required`) the daemon asked for: the host must surface it to an operator (README). */
exports.PROOF_REQUIRED = 'PROOF_REQUIRED';
/** The code of a recipient whose identity key changed (safety number): refused until a person verifies and trusts it. */
exports.UNTRUSTED_IDENTITY = 'UNTRUSTED_IDENTITY';
const MAX_RETRY_AFTER_MS = 3_600_000;
const TOKEN_SHAPE = /^[\x21-\x7e]{1,2048}$/;
const unconfirmed = () => (0, index_js_1.failedResult)('transient', exports.SEND_UNCONFIRMED);
function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
/** The challenge token of a captcha request: a visible-ASCII string, bounded (it goes only to `pendingChallenge()`, never to a result). */
function challengeOf(entry) {
    return typeof entry.token === 'string' && TOKEN_SHAPE.test(entry.token) ? entry.token : undefined;
}
/** `retryAfterSeconds` in ms, bounded to an hour; undefined when absent or not a number. */
function retryAfterMs(entry) {
    const seconds = entry.retryAfterSeconds;
    return typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0 ? Math.min(Math.round(seconds * 1000), MAX_RETRY_AFTER_MS) : undefined;
}
/** A captcha ("proof required") request: a rate-limit entry that carries a challenge token (or the type, should signal-cli name it). */
function isProofRequired(entry) {
    return entry.type === 'PROOF_REQUIRED_FAILURE' || (entry.type === 'RATE_LIMIT_FAILURE' && challengeOf(entry) !== undefined);
}
/** The failure of ONE `results` entry, the fixed word of its `type`; null for a success. */
function failureOfEntry(entry) {
    if (isProofRequired(entry)) {
        const challenge = challengeOf(entry);
        return { ok: false, result: (0, index_js_1.failedResult)('unauthorized', exports.PROOF_REQUIRED), ...(challenge === undefined ? {} : { challenge }) };
    }
    switch (entry.type) {
        case 'SUCCESS': return null;
        case 'RATE_LIMIT_FAILURE': return { ok: false, result: (0, index_js_1.failedResult)('rateLimited', 'RATE_LIMITED', retryAfterMs(entry)) };
        case 'IDENTITY_FAILURE': return { ok: false, result: (0, index_js_1.failedResult)('permanent', exports.UNTRUSTED_IDENTITY) };
        case 'UNREGISTERED_FAILURE': return { ok: false, result: (0, index_js_1.failedResult)('permanent', 'RECIPIENT_UNREGISTERED') };
        case 'INVALID_PRE_KEY_FAILURE': return { ok: false, result: (0, index_js_1.failedResult)('transient', 'RECIPIENT_PREKEYS') };
        case 'NETWORK_FAILURE': return { ok: false, result: (0, index_js_1.failedResult)('transient', 'NETWORK_FAILURE') };
        default: return { ok: false, result: (0, index_js_1.failedResult)('transient', 'SEND_FAILED') };
    }
}
/** Account-wide first (a captcha stops every delivery), then time, then THIS recipient. */
const PRIORITY = [exports.PROOF_REQUIRED, 'RATE_LIMITED', exports.UNTRUSTED_IDENTITY, 'RECIPIENT_UNREGISTERED', 'RECIPIENT_PREKEYS', 'NETWORK_FAILURE'];
const rank = (interpretation) => {
    const code = interpretation.ok ? '' : interpretation.result.code ?? '';
    const at = PRIORITY.indexOf(code);
    return at === -1 ? PRIORITY.length : at;
};
/** The entries of `results` that are objects, or null when `results` is not a non-empty list. */
function entriesOf(results) {
    if (!Array.isArray(results))
        return null;
    const entries = results.filter(isRecord);
    return entries.length === 0 ? null : entries;
}
/** One answer's entries: ok when one succeeded (the send time kept when it has the shape), else the most account-wide failure. */
function interpretEntries(entries, timestamp) {
    const failures = [];
    for (const entry of entries) {
        const failure = failureOfEntry(entry);
        if (failure === null)
            return { ok: true, timestamp: (0, ids_js_1.isSignalTimestamp)(timestamp) ? String(timestamp) : null };
        failures.push(failure);
    }
    return failures.reduce((best, next) => (rank(next) < rank(best) ? next : best));
}
/** The failure a JSON-RPC error code names when the error carries no `results`. */
function failureOfCode(code) {
    switch (code) {
        case -1: return (0, index_js_1.failedResult)('permanent', 'SEND_REFUSED');
        case -3: return (0, index_js_1.failedResult)('transient', 'DAEMON_IO_ERROR');
        case -4: return (0, index_js_1.failedResult)('permanent', exports.UNTRUSTED_IDENTITY);
        case -5: return (0, index_js_1.failedResult)('rateLimited', 'RATE_LIMITED');
        case -32600: return (0, index_js_1.failedResult)('permanent', 'BAD_REQUEST');
        case -32601: return (0, index_js_1.failedResult)('permanent', 'DAEMON_INCOMPATIBLE');
        case -32602: return (0, index_js_1.failedResult)('unauthorized', 'ACCOUNT_INVALID');
        default: return (0, index_js_1.failedResult)('transient', 'DAEMON_ERROR');
    }
}
/** A JSON-RPC `error`: its `data.response.results` when the daemon attached them (the most specific), else its `code`. */
function interpretError(error) {
    const data = isRecord(error.data) ? error.data : undefined;
    const response = data !== undefined && isRecord(data.response) ? data.response : undefined;
    const entries = entriesOf(response?.results);
    if (entries !== null) {
        const found = interpretEntries(entries, response?.timestamp);
        if (!found.ok)
            return found;
    }
    return { ok: false, result: failureOfCode(error.code) };
}
/** A JSON-RPC `result`: ok only when its `results` say a recipient got the message; an unreadable one is `SEND_UNCONFIRMED`. */
function interpretResult(result) {
    const entries = isRecord(result) ? entriesOf(result.results) : null;
    return entries === null ? { ok: false, result: unconfirmed() } : interpretEntries(entries, result.timestamp);
}
/** What went wrong before an answer came: nothing sent (`UNREACHABLE`), an unsafe socket, or an unknown outcome. */
function transportFailure(code) {
    if (code === 'UNREACHABLE')
        return (0, index_js_1.failedResult)('transient', 'DAEMON_UNREACHABLE');
    if (code === 'UNSAFE_ENDPOINT')
        return (0, index_js_1.failedResult)('unauthorized', 'ENDPOINT_UNSAFE');
    return unconfirmed();
}
/** The response line of a `send`, as a delivery outcome. Never throws; an answer that is not a JSON-RPC answer is `SEND_UNCONFIRMED`. */
function interpretSendReply(reply) {
    if (!reply.ok)
        return { ok: false, result: transportFailure(reply.code) };
    let parsed;
    try {
        parsed = JSON.parse(reply.line);
    }
    catch {
        return { ok: false, result: unconfirmed() };
    }
    if (!isRecord(parsed))
        return { ok: false, result: unconfirmed() };
    if (isRecord(parsed.error))
        return interpretError(parsed.error);
    return parsed.result === undefined ? { ok: false, result: unconfirmed() } : interpretResult(parsed.result);
}
/** The state code of a failed poll (what a settings page shows next to the channel): a fixed word, no path, no text. */
function pollCodeOf(code) {
    return code === 'UNREACHABLE' ? 'DAEMON_UNREACHABLE' : 'ENDPOINT_UNSAFE';
}
const BACKOFF_BASE_MS = 5_000;
const BACKOFF_MAX_MS = 15 * 60_000;
/** The wait after `failures` failed polls in a row: 5 s, 10 s, 20 s… up to 15 minutes; never 0 (no tight loop on an error). */
function backoffMs(failures) {
    const exponent = Math.max(0, Math.min(failures, 20) - 1);
    return Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** exponent);
}
