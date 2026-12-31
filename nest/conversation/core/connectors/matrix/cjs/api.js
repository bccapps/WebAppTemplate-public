"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.seg = exports.MatrixApi = void 0;
Object.defineProperty(exports, "isAccessToken", { enumerable: true, get: function () { return isAccessToken; } });
Object.defineProperty(exports, "outcomeOf", { enumerable: true, get: function () { return outcomeOf; } });
const index_js_1 = require("../../core/cjs/index.js");
const TOKEN_SHAPE = /^[\x21-\x7e]{8,2048}$/;
const ERRCODE_SHAPE = /^M_[A-Z0-9_]{1,60}$/;
const MAX_RETRY_AFTER_MS = 3_600_000;
/** A token that can sit in a header: visible ASCII, no blank, no line break (anything else never reaches a request). */
function isAccessToken(token) {
    return typeof token === 'string' && TOKEN_SHAPE.test(token);
}
function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function parseJson(body) {
    try {
        const parsed = JSON.parse(body);
        return isRecord(parsed) ? parsed : null;
    }
    catch {
        return null;
    }
}
function failureOf(response, json) {
    const errcode = typeof json?.errcode === 'string' && ERRCODE_SHAPE.test(json.errcode) ? json.errcode : null;
    const after = json?.retry_after_ms;
    const header = response.headers['retry-after'];
    return {
        ok: false, status: response.status, errcode,
        ...(typeof after === 'number' && Number.isFinite(after) && after >= 0 ? { retryAfterMs: Math.min(Math.round(after), MAX_RETRY_AFTER_MS) } : {}),
        ...(header === undefined ? {} : { retryAfterHeader: header }),
    };
}
/** One HTTP answer as an outcome: 2xx with a JSON object, or the failure it was. Never throws. */
function outcomeOf(response) {
    if (response.error !== undefined)
        return { ok: false, status: 0, errcode: null, transport: (0, index_js_1.isHttpErrorCode)(response.error) ? response.error : 'NETWORK' };
    const json = parseJson(response.body);
    if (response.status >= 200 && response.status < 300)
        return json === null ? { ok: false, status: 502, errcode: null } : { ok: true, status: response.status, json };
    return failureOf(response, json);
}
/** The API of one bot account on one homeserver. The token is private (not enumerable, not serialised, in no error). */
class MatrixApi {
    #base;
    #token;
    #http;
    #source;
    constructor(base, token, http, source) {
        this.#base = base;
        this.#token = token;
        this.#http = (0, index_js_1.safeHttpClient)(http);
        this.#source = source;
    }
    /** One call; the URL never carries the token (it goes in the header), whatever `query` says. */
    async call(call) {
        const query = new URLSearchParams(Object.entries(call.query ?? {}).filter(([name]) => name !== 'access_token')).toString();
        const response = await this.#http.request({
            method: call.method,
            url: `${this.#base}${call.path}${query === '' ? '' : `?${query}`}`,
            headers: { authorization: `Bearer ${this.#token}`, accept: 'application/json', ...(call.body === undefined ? {} : { 'content-type': 'application/json' }) },
            ...(call.body === undefined ? {} : { body: JSON.stringify(call.body) }),
            timeoutMs: call.timeoutMs ?? 15_000,
            ...(call.maxBodyBytes === undefined ? {} : { maxBodyBytes: call.maxBodyBytes }),
            sourceId: `${this.#source}:${call.lane}`,
            idempotent: call.idempotent,
        });
        return outcomeOf(response);
    }
    /** The bytes at a path of the homeserver, with the token: same client, same guard, no redirect followed. */
    download(path, span, nowMs) {
        return (0, index_js_1.downloadFile)(this.#http, { url: `${this.#base}${path}`, headers: { authorization: `Bearer ${this.#token}` }, sourceId: `${this.#source}:media` }, span, nowMs);
    }
}
Object.defineProperty(exports, "MatrixApi", { enumerable: true, get: function () { return MatrixApi; } });
/** A path segment (room id, event id, event type, txn id) made safe for a URL path. */
const seg = (value) => encodeURIComponent(value);
Object.defineProperty(exports, "seg", { enumerable: true, get: function () { return seg; } });
