"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.graphErrorSubcode = exports.graphErrorCode = exports.SEND_UNCONFIRMED = exports.OUTSIDE_WINDOW = void 0;
Object.defineProperty(exports, "statusFailureCode", { enumerable: true, get: function () { return statusFailureCode; } });
Object.defineProperty(exports, "failureResult", { enumerable: true, get: function () { return failureResult; } });
const index_js_1 = require("../../core/cjs/index.js");
/** The `OUTSIDE_WINDOW` code: Meta's 131047 (more than 24 h since the person last wrote) and the connector's own refusal when the host knows the window is closed. */
exports.OUTSIDE_WINDOW = 'OUTSIDE_WINDOW';
/**
 * The transient code of a send whose outcome is unknown: the non-idempotent `POST /messages` timed out or lost the connection, so
 * the message may or may not have been delivered. A relaunch may duplicate it; the host that cannot tolerate a duplicate tells this
 * code apart from the other transient ones (`QUEUE_FULL`, `WHATSAPP_UNAVAILABLE`: nothing was sent).
 */
exports.SEND_UNCONFIRMED = 'SEND_UNCONFIRMED';
/**
 * Account-wide Meta errors: the account, the app, the token or the configuration (tout s'arrête). From memory, NOT on Meta's
 * error-code page read on 2026-11-29 (to be confirmed): 133010 (number not registered), 131037 (display name not approved),
 * 131045 (number not registered / certificate), 368 (account blocked for policy violations), 0 (auth exception), 3 (API method
 * not allowed), 200-299 (permissions), and 100 with `error_subcode` 33 (the `phone_number_id` does not exist or is not reachable
 * with this token: a configuration error, not a bad message).
 */
const ACCOUNT_CODES = new Map([
    [133010, 'ACCOUNT_NOT_REGISTERED'], [131037, 'DISPLAY_NAME_NOT_APPROVED'], [131045, 'NUMBER_NOT_REGISTERED'], [368, 'ACCOUNT_BLOCKED'], [0, 'AUTH_EXCEPTION'], [3, 'PERMISSION_DENIED'],
]);
const BAD_PHONE_NUMBER_ID_SUBCODE = 33;
/** The account-wide class and word of an error, or undefined: a code of the table above, 200-299, or 100 with subcode 33. */
function accountError(code, subcode) {
    if (code >= 200 && code <= 299)
        return 'PERMISSION_DENIED';
    if (code === 100 && subcode === BAD_PHONE_NUMBER_ID_SUBCODE)
        return 'PHONE_NUMBER_ID_INVALID';
    return ACCOUNT_CODES.get(code);
}
/**
 * The ignored code of a failed delivery status (`statuses[]`, a message accepted earlier that Meta then could not deliver), by the
 * integer error code it carries (never the number or the message text): `STATUS_FAILED_OUTSIDE_WINDOW` (131047, more than 24 h since
 * the person wrote), `STATUS_FAILED_UNDELIVERABLE` (131026 recipient cannot receive it, 131049 Meta chose not to deliver, 131050
 * the person opted out, 130472 the number is in a Meta experiment), `STATUS_FAILED` otherwise. A later lot (N7b) maps them to
 * delivery events.
 */
function statusFailureCode(code) {
    if (code === 131047)
        return 'STATUS_FAILED_OUTSIDE_WINDOW';
    return code !== undefined && [131026, 131049, 131050, 130472].includes(code) ? 'STATUS_FAILED_UNDELIVERABLE' : 'STATUS_FAILED';
}
/**
 * Graph / WhatsApp error codes this connector tells apart. Read on Meta's error-code page on 2026-11-29: 130429, 131056, 131026,
 * 131047, 131051, 131048, 131049, 131050, 131031, 131000, 131016, 190, 100, 132000-132016, 80007, 4, 131042, 131005, 130472.
 * From memory and NOT on that page (to be confirmed): 131030, 131021, 131008, 131009, 131057, 133004, 132018 (the page lists it
 * for the Marketing Messages API only), the Graph codes 1, 2 and 10.
 */
const ERROR_CODES = new Map([
    [190, ['unauthorized', 'TOKEN_INVALID']], [10, ['unauthorized', 'PERMISSION_DENIED']], [131005, ['unauthorized', 'PERMISSION_DENIED']],
    [131031, ['unauthorized', 'ACCOUNT_RESTRICTED']], [131042, ['unauthorized', 'BILLING_ISSUE']],
    [130429, ['rateLimited', 'THROUGHPUT_LIMIT']], [131056, ['rateLimited', 'PAIR_RATE_LIMIT']], [131048, ['rateLimited', 'SPAM_RATE_LIMIT']],
    [80007, ['rateLimited', 'ACCOUNT_RATE_LIMIT']], [4, ['rateLimited', 'APP_RATE_LIMIT']],
    [131026, ['permanent', 'RECIPIENT_UNREACHABLE']], [131047, ['permanent', exports.OUTSIDE_WINDOW]], [131051, ['permanent', 'MESSAGE_TYPE_UNSUPPORTED']],
    [131049, ['permanent', 'NOT_DELIVERED_POLICY']], [131050, ['permanent', 'RECIPIENT_OPTED_OUT']], [131030, ['permanent', 'RECIPIENT_NOT_ALLOWED']],
    [130472, ['permanent', 'RECIPIENT_EXPERIMENT']], [131021, ['permanent', 'RECIPIENT_IS_SENDER']],
    [132000, ['permanent', 'TEMPLATE_PARAMS_MISMATCH']], [132001, ['permanent', 'TEMPLATE_NOT_FOUND']], [132005, ['permanent', 'TEMPLATE_TEXT_TOO_LONG']],
    [132007, ['permanent', 'TEMPLATE_POLICY']], [132012, ['permanent', 'TEMPLATE_PARAM_FORMAT']], [132015, ['permanent', 'TEMPLATE_PAUSED']],
    [132016, ['permanent', 'TEMPLATE_DISABLED']], [132018, ['permanent', 'TEMPLATE_PARAM_INVALID']],
    [100, ['permanent', 'BAD_REQUEST']], [131008, ['permanent', 'BAD_REQUEST']], [131009, ['permanent', 'BAD_REQUEST']],
    [1, ['transient', 'WHATSAPP_UNAVAILABLE']], [2, ['transient', 'WHATSAPP_UNAVAILABLE']], [131000, ['transient', 'WHATSAPP_ERROR']],
    [131016, ['transient', 'WHATSAPP_UNAVAILABLE']], [131057, ['transient', 'WHATSAPP_UNAVAILABLE']], [133004, ['transient', 'WHATSAPP_UNAVAILABLE']],
]);
/** One integer field of the `error` object of a Graph error body, or undefined (not JSON, no error object, not an integer). */
function graphErrorInteger(body, field) {
    try {
        const parsed = JSON.parse(body);
        const error = typeof parsed === 'object' && parsed !== null ? parsed.error : undefined;
        const value = typeof error === 'object' && error !== null ? error[field] : undefined;
        return typeof value === 'number' && Number.isInteger(value) ? value : undefined;
    }
    catch {
        return undefined;
    }
}
/** The numeric `error.code` of a Graph error body, or undefined (not JSON, no error object, a code that is not an integer). */
const graphErrorCode = (body) => graphErrorInteger(body, 'code');
Object.defineProperty(exports, "graphErrorCode", { enumerable: true, get: function () { return graphErrorCode; } });
/** The numeric `error.error_subcode` of a Graph error body, or undefined. */
const graphErrorSubcode = (body) => graphErrorInteger(body, 'error_subcode');
Object.defineProperty(exports, "graphErrorSubcode", { enumerable: true, get: function () { return graphErrorSubcode; } });
/**
 * The delivery result of a failed call. A known error code wins over the HTTP status (Meta answers 400 for a closed window as
 * for a bad parameter); `rateLimited` carries `Retry-After` when sent. Without a known code: no answer, 429, 5xx, 401 / 403 and
 * any other status as `classifyHttp` classes them (`HTTP_<status>`). Never a message, a number or a token.
 */
function failureResult(response, nowMs) {
    if (response.error !== undefined)
        return (0, index_js_1.classifyHttp)(response, nowMs);
    const code = (0, exports.graphErrorCode)(response.body);
    const account = code === undefined ? undefined : accountError(code, (0, exports.graphErrorSubcode)(response.body));
    if (account !== undefined)
        return (0, index_js_1.failedResult)('unauthorized', account);
    const mapped = ERROR_CODES.get(code ?? -1);
    if (mapped === undefined)
        return (0, index_js_1.classifyHttp)(response, nowMs);
    const [failure, word] = mapped;
    return failure === 'rateLimited' || failure === 'transient' ? (0, index_js_1.failedResult)(failure, word, (0, index_js_1.retryAfterMsOf)(response.headers['retry-after'], nowMs)) : (0, index_js_1.failedResult)(failure, word);
}
