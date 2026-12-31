"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.WhatsAppApi = exports.isApiVersion = exports.isAccessToken = exports.API_HOST = void 0;
Object.defineProperty(exports, "wamidOf", { enumerable: true, get: function () { return wamidOf; } });
Object.defineProperty(exports, "outcomeOf", { enumerable: true, get: function () { return outcomeOf; } });
const index_js_1 = require("../../core/cjs/index.js");
const failures_js_1 = require("./failures.js");
const ids_js_1 = require("./ids.js");
/** The one host of the API calls; a media is also downloaded from `FILE_HOSTS` (`files.ts`), with the token. */
exports.API_HOST = 'https://graph.facebook.com';
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{20,512}$/;
const VERSION_SHAPE = /^v\d{1,2}\.\d{1,2}$/;
const isAccessToken = (token) => typeof token === 'string' && TOKEN_SHAPE.test(token);
Object.defineProperty(exports, "isAccessToken", { enumerable: true, get: function () { return isAccessToken; } });
const isApiVersion = (version) => typeof version === 'string' && VERSION_SHAPE.test(version);
Object.defineProperty(exports, "isApiVersion", { enumerable: true, get: function () { return isApiVersion; } });
/** A deleted or foreign media answers 404 or Graph's code 100: that file is gone, not the account. */
function mediaOutcome(response, nowMs) {
    if (response.error !== undefined)
        return { ok: false, result: (0, failures_js_1.failureResult)(response, nowMs) };
    if (response.status === 404 || (response.status !== 200 && (0, failures_js_1.graphErrorCode)(response.body) === 100))
        return { ok: false, result: (0, index_js_1.failedResult)('permanent', 'FILE_GONE') };
    if (response.status !== 200)
        return { ok: false, result: (0, failures_js_1.failureResult)(response, nowMs) };
    try {
        const parsed = JSON.parse(response.body);
        if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed))
            return { ok: true, media: parsed };
    }
    catch {
        // Not JSON: the same answer as any other unreadable body.
    }
    return { ok: false, result: (0, index_js_1.failedResult)('transient', 'WHATSAPP_ERROR') };
}
/**
 * A 2xx answer is a success even when its body is unreadable: `POST /messages` is not idempotent, and a retry of a message
 * that was accepted would send it twice. The id is kept only when it has the shape of a `wamid`.
 */
function wamidOf(response) {
    try {
        const parsed = JSON.parse(response.body);
        const messages = typeof parsed === 'object' && parsed !== null ? parsed.messages : undefined;
        const first = Array.isArray(messages) ? messages[0] : undefined;
        const id = typeof first === 'object' && first !== null ? first.id : undefined;
        return (0, ids_js_1.isWamid)(id) ? id : null;
    }
    catch {
        return null;
    }
}
/**
 * A 2xx is a send; a timeout or a lost connection is `transient/SEND_UNCONFIRMED` (the non-idempotent POST may have been accepted:
 * a relaunch can duplicate the message); anything else is classified by `failureResult`.
 */
function outcomeOf(response, nowMs) {
    if (response.error === 'TIMEOUT' || response.error === 'NETWORK')
        return { ok: false, result: (0, index_js_1.failedResult)('transient', failures_js_1.SEND_UNCONFIRMED) };
    if (response.error === undefined && response.status >= 200 && response.status < 300)
        return { ok: true, wamid: wamidOf(response) };
    return { ok: false, result: (0, failures_js_1.failureResult)(response, nowMs) };
}
/** The messages endpoint of one business number. The token is private to the instance (not enumerable, not serialised, not in any error). */
class WhatsAppApi {
    #token;
    #http;
    #instance;
    #version;
    #clock;
    constructor(token, instance, version, http, clock) {
        if (!(0, exports.isAccessToken)(token))
            throw new Error('WhatsAppConnector: the access token does not have the shape of a Meta access token');
        this.#token = token;
        this.#instance = instance;
        this.#version = version;
        this.#http = (0, index_js_1.safeHttpClient)(http);
        this.#clock = clock;
    }
    /** One POST of `payload` as JSON to `/<version>/<number>/messages` (never retried by the client: it sends a message). */
    async post(payload, lane, timeoutMs = 15_000) {
        const response = await this.#http.request({
            method: 'POST',
            url: `${exports.API_HOST}/${this.#version}/${this.#instance}/messages`,
            headers: { 'content-type': 'application/json', accept: 'application/json', authorization: `Bearer ${this.#token}` },
            body: JSON.stringify(payload),
            timeoutMs,
            sourceId: `whatsapp:${this.#instance}:${lane}`,
            idempotent: false,
        });
        return outcomeOf(response, this.#clock());
    }
    /** `GET /<version>/<media-id>?phone_number_id=<number>`: refused by Meta when the media is not of this number. */
    async media(id, span) {
        const response = await this.#http.request({
            method: 'GET',
            url: `${exports.API_HOST}/${this.#version}/${id}?phone_number_id=${this.#instance}`,
            headers: { accept: 'application/json', authorization: `Bearer ${this.#token}` },
            timeoutMs: Math.min(15_000, span.remainingMs()),
            signal: span.signal,
            sourceId: `whatsapp:${this.#instance}:files`,
            idempotent: true,
        });
        return mediaOutcome(response, this.#clock());
    }
    /** The bytes at a media address, with the token. The caller has judged `url` against `FILE_HOSTS`. */
    download(url, span) {
        // The media host is reported to refuse a client without a `User-Agent`, which a host's guarded client does not add.
        const source = { url, headers: { authorization: `Bearer ${this.#token}`, 'user-agent': 'vx-conversation-core' }, sourceId: `whatsapp:${this.#instance}:files` };
        return (0, index_js_1.downloadFile)(this.#http, source, span, this.#clock());
    }
}
Object.defineProperty(exports, "WhatsAppApi", { enumerable: true, get: function () { return WhatsAppApi; } });
