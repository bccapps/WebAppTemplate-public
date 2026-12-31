"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.BotApi = void 0;
Object.defineProperty(exports, "isBotToken", { enumerable: true, get: function () { return isBotToken; } });
Object.defineProperty(exports, "botIdOf", { enumerable: true, get: function () { return botIdOf; } });
Object.defineProperty(exports, "outcomeOf", { enumerable: true, get: function () { return outcomeOf; } });
const index_js_1 = require("../../core/cjs/index.js");
const API_HOST = 'api.telegram.org';
const API_BASE = `https://${API_HOST}`;
// A `file_path` of `getFile` (`voice/file_12.oga`, `documents/file_3.pdf`): up to five segments of `[A-Za-z0-9_.-]`, none starting with
// a dot (so no `.` and no `..`), no slash at either end, no `//`, no `%`, `?`, `#`, `@`, `\` or `:`. It is the only part of a file URL that
// does not come from this file, and it comes from Telegram's answer, never from an update.
const FILE_PATH = /^(?:[A-Za-z0-9_-][A-Za-z0-9_.-]{0,99}\/){0,4}[A-Za-z0-9_-][A-Za-z0-9_.-]{0,99}$/;
const TOKEN_SHAPE = /^\d{1,20}:[A-Za-z0-9_-]{1,200}$/;
const BOT_ID = /^(\d{1,20}):/;
/** A token shaped like the Bot API's (`<bot id>:<secret>`): anything else never reaches a URL. */
function isBotToken(token) {
    return typeof token === 'string' && TOKEN_SHAPE.test(token);
}
/** The public bot id of a token (the part before the colon): not secret, the `instance` of the connector. */
function botIdOf(token) {
    const match = BOT_ID.exec(token);
    return match === null ? null : (match[1] ?? null);
}
const DESCRIPTION_KINDS = [
    ['message is not modified', 'NOT_MODIFIED'],
    ['message to edit not found', 'MESSAGE_GONE'],
    ['message to delete not found', 'MESSAGE_GONE'],
    ['message to react not found', 'MESSAGE_GONE'],
    ["message can't be edited", 'MESSAGE_GONE'],
    ["message can't be deleted", 'CANNOT_DELETE'],
    ['chat not found', 'CHAT_NOT_FOUND'],
    ["can't parse entities", 'BAD_MARKUP'],
    ["can't find end tag", 'BAD_MARKUP'],
    ['unsupported start tag', 'BAD_MARKUP'],
    ['message is too long', 'TEXT_TOO_LONG'],
    ['button_data_invalid', 'BAD_KEYBOARD'],
    ['reply markup is invalid', 'BAD_KEYBOARD'],
    ['query is too old', 'QUERY_EXPIRED'],
    ['query id is invalid', 'QUERY_EXPIRED'],
    ['file is too big', 'FILE_TOO_BIG'],
    ['request entity too large', 'FILE_TOO_BIG'],
    ['invalid file_id', 'BAD_FILE_REF'],
    ['wrong file_id', 'BAD_FILE_REF'],
    ['photo_invalid_dimensions', 'BAD_FILE'],
    ['file must be non-empty', 'BAD_FILE'],
    ['wrong type of the web page content', 'BAD_FILE'],
];
function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function kindOf(status, description, parameters) {
    if (status === 401 || status === 404)
        return 'TOKEN_INVALID';
    if (status === 403)
        return 'BOT_BLOCKED';
    if (status === 409)
        return 'WEBHOOK_SET';
    if (status === 429)
        return 'RATE_LIMITED';
    if (parameters.migrate_to_chat_id !== undefined)
        return 'CHAT_MIGRATED';
    const lower = description.toLowerCase();
    return DESCRIPTION_KINDS.find(([words]) => lower.includes(words))?.[1] ?? 'OTHER';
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
function failureOf(response, envelope) {
    const declared = envelope?.error_code;
    const status = response.status === 200 ? (typeof declared === 'number' && Number.isInteger(declared) ? declared : 502) : response.status;
    const parameters = isRecord(envelope?.parameters) ? envelope.parameters : {};
    const description = typeof envelope?.description === 'string' ? envelope.description : '';
    const after = parameters.retry_after;
    const header = response.headers['retry-after'];
    return {
        ok: false, status, kind: kindOf(status, description, parameters),
        ...(typeof after === 'number' && Number.isFinite(after) ? { retryAfterSec: after } : {}),
        ...(header === undefined ? {} : { retryAfterHeader: header }),
    };
}
/** The outcome of one HTTP answer: `ok: true` with the `result`, or the failure it was. Never throws. */
function outcomeOf(response) {
    if (response.error !== undefined)
        return { ok: false, status: 0, kind: 'OTHER', transport: (0, index_js_1.isHttpErrorCode)(response.error) ? response.error : 'NETWORK' };
    const envelope = parseEnvelope(response.body);
    if (response.status === 200 && envelope?.ok === true)
        return { ok: true, result: envelope.result };
    return failureOf(response, envelope);
}
const NON_IDEMPOTENT = new Set(['sendMessage', 'sendDocument', 'sendPhoto', 'sendVoice', 'sendChatAction']);
/**
 * Whether a second identical call is harmless (`HttpRequest.idempotent`): everything but the sends (`sendMessage`, and the file
 * sends), which would send a second message. A repeated edit to the same text answers `message is not modified`, a repeated
 * delete `message to delete not found`, a repeated poll with the same offset the same batch, a repeated answer, webhook,
 * `getMe` or `getFile` call the same state.
 */
function isIdempotent(method) {
    return !NON_IDEMPOTENT.has(method);
}
/** The Bot API of one bot. The token is private to the instance (not enumerable, not serialised, not in any error). */
class BotApi {
    instance;
    #token;
    #http;
    constructor(token, http) {
        const instance = isBotToken(token) ? botIdOf(token) : null;
        if (instance === null)
            throw new Error('TelegramConnector: the bot token does not have the Bot API shape');
        this.instance = instance;
        this.#token = token;
        this.#http = (0, index_js_1.safeHttpClient)(http);
    }
    /** One POST of `payload` as JSON to `method`: the URL (token inside) is built here and goes to the client only. */
    async call(method, payload, options) {
        const response = await this.#http.request({
            method: 'POST',
            url: this.#methodUrl(method),
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify(payload),
            timeoutMs: options.timeoutMs ?? 15_000,
            sourceId: `telegram:${this.instance}:${options.lane}`,
            idempotent: isIdempotent(method),
        });
        return outcomeOf(response);
    }
    /** One multipart POST (a file upload) to `method`; never retried by an adapter that honours `idempotent`. */
    async upload(method, body, options) {
        const response = await this.#http.request({
            method: 'POST',
            url: this.#methodUrl(method),
            headers: { 'content-type': `multipart/form-data; boundary=${body.boundary}`, accept: 'application/json' },
            bodyBytes: body.bytes,
            timeoutMs: options.timeoutMs ?? 60_000,
            sourceId: `telegram:${this.instance}:${options.lane}`,
            idempotent: isIdempotent(method),
        });
        return outcomeOf(response);
    }
    /**
     * The bytes of a file at `filePath` (from `getFile`), at most `maxBytes`: the URL is `https://api.telegram.org/file/bot<token>/<path>`
     * built here, the path checked against a strict shape first and the finished URL against the API host and the exact
     * expected path (a `file_path` can never move the request to another host or another endpoint). The token is in that URL: it
     * goes to the client only, and a failure is a status and a code. `signal`: the caller's cancellation, handed to the client (a caller
     * that gives up on the download aborts it, and the client stops reading).
     */
    async download(filePath, options) {
        const url = this.#fileUrl(filePath);
        if (url === null)
            return { ok: false, reason: 'BAD_PATH', status: 0 };
        const response = await this.#http.request({
            method: 'GET', url, headers: { accept: 'application/octet-stream' }, timeoutMs: options.timeoutMs, maxBodyBytes: options.maxBytes,
            responseType: 'bytes', sourceId: `telegram:${this.instance}:file`, idempotent: true, ...(options.signal === undefined ? {} : { signal: options.signal }),
        });
        if (response.error !== undefined)
            return { ok: false, reason: 'HTTP', status: 0, transport: (0, index_js_1.isHttpErrorCode)(response.error) ? response.error : 'NETWORK' };
        const retry = response.headers['retry-after'];
        if (response.status !== 200)
            return { ok: false, reason: 'HTTP', status: response.status, ...(retry === undefined ? {} : { retryAfterHeader: retry }) };
        return response.bytes instanceof Uint8Array ? { ok: true, bytes: response.bytes } : { ok: false, reason: 'NO_BYTES', status: 200 };
    }
    #methodUrl(method) {
        return `${API_BASE}/bot${this.#token}/${method}`;
    }
    /** The download URL of `filePath`, or null when the path or the finished URL is not exactly what it must be. */
    #fileUrl(filePath) {
        if (typeof filePath !== 'string' || !FILE_PATH.test(filePath) || filePath.length > 300)
            return null;
        const prefix = `/file/bot${this.#token}/`;
        const url = `${API_BASE}${prefix}${filePath}`;
        const verdict = (0, index_js_1.validateTargetUrl)(url, { admin: false });
        if (!verdict.ok || verdict.url.host !== API_HOST || verdict.url.search !== '' || verdict.url.pathname !== `${prefix}${filePath}`)
            return null;
        return url;
    }
}
Object.defineProperty(exports, "BotApi", { enumerable: true, get: function () { return BotApi; } });
