"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
Object.defineProperty(exports, "isDeliveryCode", { enumerable: true, get: function () { return isDeliveryCode; } });
Object.defineProperty(exports, "isSafeCode", { enumerable: true, get: function () { return isSafeCode; } });
Object.defineProperty(exports, "sentResult", { enumerable: true, get: function () { return sentResult; } });
Object.defineProperty(exports, "failedResult", { enumerable: true, get: function () { return failedResult; } });
Object.defineProperty(exports, "retryAfterMsOf", { enumerable: true, get: function () { return retryAfterMsOf; } });
Object.defineProperty(exports, "classifyHttp", { enumerable: true, get: function () { return classifyHttp; } });
Object.defineProperty(exports, "sanitizeResult", { enumerable: true, get: function () { return sanitizeResult; } });
const redaction_js_1 = require("./redaction.js");
const trace_js_1 = require("./trace.js");
const CODE_SHAPE = /^[A-Za-z0-9_.:-]{1,64}$/;
/** The longest wait honoured; beyond, the core gives up anyway (plan §11.13: `retryAfterMs` over an hour = give up). */
const MAX_RETRY_AFTER_MS = 3_600_000;
const STATUSES = ['queued', 'sent', 'failed', 'skipped', 'duplicate'];
const FAILURES = ['transient', 'rateLimited', 'permanent', 'unauthorized'];
/** True for a code the contract accepts (its shape only). */
function isDeliveryCode(code) {
    return CODE_SHAPE.test(code);
}
/**
 * True for a code that is safe to write in a trace and to give the core: the contract's shape, nothing the redactor would change (a
 * token shaped like a code, `123456789:AAH…`), and no long random run (a link code, a secret). A connector's `code`
 * and `ignored.code` pass through it: a code is a fixed word of the connector, never a value taken from the channel.
 */
function isSafeCode(code, redact = redaction_js_1.maskKnownSecrets) {
    return typeof code === 'string' && CODE_SHAPE.test(code) && redact(code) === code && !(0, trace_js_1.looksRandom)(code);
}
function sentResult(code) {
    return code === undefined ? { status: 'sent' } : { status: 'sent', code };
}
function failedResult(failure, code, retryAfterMs) {
    const result = { status: 'failed', failure, code };
    return retryAfterMs === undefined ? result : { ...result, retryAfterMs };
}
/** `Retry-After` (seconds or an HTTP date) in ms, bounded; absent or unreadable = undefined. */
function retryAfterMsOf(header, nowMs) {
    if (header === undefined || header.trim() === '')
        return undefined;
    const seconds = /^\d{1,7}$/.test(header.trim()) ? Number(header.trim()) * 1000 : Date.parse(header) - nowMs;
    if (!Number.isFinite(seconds))
        return undefined;
    return Math.min(Math.max(0, Math.round(seconds)), MAX_RETRY_AFTER_MS);
}
/** Client errors that no retry of the same target can fix: refused by the guard or the URL rules, or a redirect (never followed). */
const PERMANENT_CLIENT_CODES = ['ADDRESS_REFUSED', 'INVALID_URL', 'HTTPS_REQUIRED', 'CREDENTIALS_IN_URL', 'REDIRECT_REFUSED'];
/**
 * The usual classification of an HTTP answer: 2xx `sent`; 429 `rateLimited`; 408, 5xx and no answer `transient` (429, 408
 * and 5xx carry `Retry-After` as `retryAfterMs`); 401 / 403 `unauthorized`; any other status (4xx, a 3xx the client did
 * not follow) `permanent`. A client error is `permanent` when no retry can change it (`PERMANENT_CLIENT_CODES`: the
 * guard, the URL, a redirect), else `transient` (timeout, network, oversized answer). Code `HTTP_<status>` or the
 * client's code. A channel whose API answers 200 with an error inside (Telegram `ok: false`, Slack `ok: false`) refines it.
 */
function classifyHttp(response, nowMs) {
    const { status, error } = response;
    if (error !== undefined)
        return failedResult(PERMANENT_CLIENT_CODES.includes(error) ? 'permanent' : 'transient', error);
    const code = `HTTP_${status}`;
    if (status >= 200 && status < 300)
        return sentResult();
    const retryAfterMs = retryAfterMsOf(response.headers['retry-after'], nowMs);
    if (status === 429)
        return failedResult('rateLimited', code, retryAfterMs);
    if (status === 401 || status === 403)
        return failedResult('unauthorized', code);
    if (status === 408 || status >= 500 || status === 0)
        return failedResult('transient', code, retryAfterMs);
    return failedResult('permanent', code);
}
/** What a connector that answered with something that is not a result gets: a permanent failure (a bug is not retried). */
const invalidResult = () => failedResult('permanent', 'CONNECTOR_RESULT_INVALID');
/**
 * A connector's result made contract-safe before it reaches the core: not an object, or a status / failure class the
 * contract does not know, is `CONNECTOR_RESULT_INVALID`; a code that is not `isSafeCode` is replaced
 * (`CONNECTOR_CODE_INVALID`: what it said is dropped, it might be a message or a token); `failed` always has a class;
 * `failure` and `retryAfterMs` only where they belong; `retryAfterMs` a bounded whole number.
 */
function sanitizeResult(result, redact = redaction_js_1.maskKnownSecrets) {
    if (typeof result !== 'object' || result === null)
        return invalidResult();
    const { status, failure, retryAfterMs, code: raw } = result;
    if (typeof status !== 'string' || !STATUSES.includes(status))
        return invalidResult();
    if (failure !== undefined && !FAILURES.includes(failure))
        return invalidResult();
    const code = raw === undefined ? undefined : isSafeCode(raw, redact) ? raw : 'CONNECTOR_CODE_INVALID';
    if (status !== 'failed')
        return code === undefined ? { status: status } : { status: status, code };
    const bounded = typeof retryAfterMs === 'number' && Number.isFinite(retryAfterMs) ? Math.min(Math.max(0, Math.round(retryAfterMs)), MAX_RETRY_AFTER_MS) : undefined;
    return failedResult(failure ?? 'transient', code ?? 'FAILED', bounded);
}
