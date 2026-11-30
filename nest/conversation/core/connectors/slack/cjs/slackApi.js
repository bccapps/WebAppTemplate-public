"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SlackApi = exports.API_BASE = void 0;
Object.defineProperty(exports, "isBotToken", { enumerable: true, get: function () { return isBotToken; } });
Object.defineProperty(exports, "outcomeOf", { enumerable: true, get: function () { return outcomeOf; } });
const index_js_1 = require("../../core/cjs/index.js");
/** The one host the token is ever sent to (Web API, `https://slack.com/api/<method>`). */
exports.API_BASE = 'https://slack.com/api';
const TOKEN_SHAPE = /^xoxb-[A-Za-z0-9-]{10,200}$/;
/** A bot token shaped like Slack's (`xoxb-…`): anything else never reaches a header. */
function isBotToken(token) {
    return typeof token === 'string' && TOKEN_SHAPE.test(token);
}
/** The `error` words of the Web API this connector tells apart (<https://docs.slack.dev/reference/methods/chat.postMessage/>, read 2026-11-29; `msg_too_long` is not on that page, kept as a probable word: to be confirmed). */
const ERROR_KINDS = new Map([
    ['invalid_auth', 'TOKEN_INVALID'], ['not_authed', 'TOKEN_INVALID'], ['token_revoked', 'TOKEN_INVALID'],
    ['token_expired', 'TOKEN_INVALID'], ['account_inactive', 'TOKEN_INVALID'],
    ['ratelimited', 'RATE_LIMITED'], ['rate_limited', 'RATE_LIMITED'],
    ['channel_not_found', 'CHANNEL_NOT_FOUND'], ['user_not_found', 'USER_NOT_FOUND'],
    ['not_in_channel', 'NOT_IN_CHANNEL'], ['user_not_in_channel', 'NOT_IN_CHANNEL'], ['is_archived', 'CHANNEL_ARCHIVED'],
    ['message_not_found', 'MESSAGE_GONE'], ['cant_update_message', 'MESSAGE_LOCKED'], ['cant_delete_message', 'MESSAGE_LOCKED'],
    ['edit_window_closed', 'EDIT_WINDOW_CLOSED'], ['msg_too_long', 'TEXT_TOO_LONG'], ['msg_blocks_too_long', 'TEXT_TOO_LONG'],
    ['invalid_blocks', 'BAD_BLOCKS'], ['invalid_blocks_format', 'BAD_BLOCKS'], ['no_text', 'NO_TEXT'],
    ['missing_scope', 'MISSING_SCOPE'], ['no_permission', 'NO_PERMISSION'], ['restricted_action', 'NO_PERMISSION'],
    ['fatal_error', 'UNAVAILABLE'], ['internal_error', 'UNAVAILABLE'], ['service_unavailable', 'UNAVAILABLE'], ['request_timeout', 'UNAVAILABLE'],
]);
function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function parseEnvelope(body) {
    try {
        const parsed = JSON.parse(body);
        return isRecord(parsed) ? parsed : null;
    }
    catch {
        return null;
    }
}
function kindOf(status, error) {
    if (status === 429)
        return 'RATE_LIMITED';
    if (status === 401 || status === 403)
        return 'TOKEN_INVALID';
    return typeof error === 'string' ? (ERROR_KINDS.get(error) ?? 'OTHER') : 'OTHER';
}
function failureOf(response, envelope) {
    const header = response.headers['retry-after'];
    const status = response.status === 200 && envelope === null ? 502 : response.status;
    return { ok: false, status, kind: kindOf(status, envelope?.error), ...(header === undefined ? {} : { retryAfterHeader: header }) };
}
/** The outcome of one HTTP answer: `ok: true` with the body, or the failure it was. Never throws. */
function outcomeOf(response) {
    if (response.error !== undefined)
        return { ok: false, status: 0, kind: 'OTHER', transport: (0, index_js_1.isHttpErrorCode)(response.error) ? response.error : 'NETWORK' };
    const envelope = parseEnvelope(response.body);
    if (response.status === 200 && envelope?.ok === true)
        return { ok: true, body: envelope };
    return failureOf(response, envelope);
}
/**
 * Whether a second identical call is harmless (`HttpRequest.idempotent`): `chat.update` to the same content and `chat.delete`
 * (a second one answers `message_not_found`) are; `chat.postMessage` and `chat.postEphemeral` would send a second message.
 */
function isIdempotent(method) {
    return method === 'chat.update' || method === 'chat.delete';
}
/** The Web API of one bot. The token is private to the instance (not enumerable, not serialised, not in any error). */
class SlackApi {
    #token;
    #http;
    #instance;
    constructor(token, instance, http) {
        if (!isBotToken(token))
            throw new Error('SlackConnector: the bot token does not have the Slack bot token shape (xoxb-…)');
        this.#token = token;
        this.#instance = instance;
        this.#http = (0, index_js_1.safeHttpClient)(http);
    }
    /** One POST of `payload` as JSON to `method`: the bearer header is built here and goes to the client only. */
    async call(method, payload, options) {
        const response = await this.#http.request({
            method: 'POST',
            url: `${exports.API_BASE}/${method}`,
            headers: { 'content-type': 'application/json; charset=utf-8', accept: 'application/json', authorization: `Bearer ${this.#token}` },
            body: JSON.stringify(payload),
            timeoutMs: options.timeoutMs ?? 15_000,
            sourceId: `slack:${this.#instance}:${options.lane}`,
            idempotent: isIdempotent(method),
        });
        return outcomeOf(response);
    }
}
Object.defineProperty(exports, "SlackApi", { enumerable: true, get: function () { return SlackApi; } });
