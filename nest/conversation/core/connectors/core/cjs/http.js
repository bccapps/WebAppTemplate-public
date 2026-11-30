"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.HTTP_ERROR_CODES = void 0;
exports.isHttpErrorCode = isHttpErrorCode;
exports.isRetryableRequest = isRetryableRequest;
exports.httpFailure = httpFailure;
exports.safeHttpClient = safeHttpClient;
exports.fetchHttpClient = fetchHttpClient;
exports.defaultAddressGuard = defaultAddressGuard;
exports.guardedLookup = guardedLookup;
exports.guardedHttpClient = guardedHttpClient;
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// The injected HTTP client (plan §6: every outbound call of a connector goes through it; in a VX app, an adapter over
// `throttledFetch`, which spaces, retries and never throws). The port never throws either: a failure is a response with
// `status: 0` and an `error` code. A request URL may embed a channel token (Telegram's Bot API does): no implementation
// here ever logs a URL or puts one in an error, and a code is all a failure says.
const node_http_1 = __importDefault(require("node:http"));
const node_https_1 = __importDefault(require("node:https"));
const promises_1 = require("node:dns/promises");
const node_net_1 = require("node:net");
const netGuard_js_1 = require("./netGuard.js");
/** The only failure words an `HttpResponse.error` may carry. */
exports.HTTP_ERROR_CODES = ['TIMEOUT', 'NETWORK', 'ADDRESS_REFUSED', 'REDIRECT_REFUSED', 'INVALID_URL', 'HTTPS_REQUIRED', 'CREDENTIALS_IN_URL', 'BODY_TOO_LARGE'];
/** True for one of the known codes: a host client's free-text error (it may quote the URL, so the token) is not one. */
function isHttpErrorCode(value) {
    return typeof value === 'string' && exports.HTTP_ERROR_CODES.includes(value);
}
/** Whether a transport-level retry of `request` is allowed: its `idempotent` hint, else GET / PUT / DELETE yes, POST / PATCH no. */
function isRetryableRequest(request) {
    return request.idempotent ?? (request.method === 'GET' || request.method === 'PUT' || request.method === 'DELETE');
}
const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_BODY = 1024 * 1024;
/** A failed exchange. */
function httpFailure(error) {
    return { status: 0, body: '', headers: {}, error };
}
/** A response whose `error`, when there is one, is a known code: any other value (a message quoting the URL) becomes `NETWORK`. */
function knownError(response) {
    const { error } = response;
    if (error === undefined || isHttpErrorCode(error))
        return response;
    return { ...response, error: 'NETWORK' };
}
/**
 * Any client made safe: whatever it throws becomes `NETWORK` (a host adapter cannot break a delivery), and an `error` that
 * is not one of `HTTP_ERROR_CODES` is replaced by `NETWORK` (an adapter may put the error text, URL included, there).
 */
function safeHttpClient(client) {
    return {
        async request(request) {
            try {
                return knownError(await client.request(request));
            }
            catch {
                return httpFailure('NETWORK');
            }
        },
    };
}
async function readBounded(response, maxBytes) {
    const declared = Number(response.headers.get('content-length') ?? '0');
    if (declared > maxBytes)
        return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    return bytes.length > maxBytes ? null : new TextDecoder().decode(bytes);
}
function headersOf(headers) {
    const out = {};
    headers.forEach((value, name) => {
        out[name.toLowerCase()] = value;
    });
    return out;
}
async function fetchOnce(fetchImpl, request, signal) {
    const init = { method: request.method, redirect: 'manual', signal };
    if (request.headers !== undefined)
        init.headers = { ...request.headers };
    if (request.body !== undefined)
        init.body = request.body;
    const response = await fetchImpl(request.url, init);
    const body = await readBounded(response, request.maxBodyBytes ?? DEFAULT_MAX_BODY);
    if (body === null)
        return httpFailure('BODY_TOO_LARGE');
    return { status: response.status, body, headers: headersOf(response.headers) };
}
/**
 * `run` under a HARD deadline covering the whole exchange (connection, headers, body): the signal is aborted at the
 * deadline AND the call is abandoned (rejects `TimeoutError`) even when the injected `fetch` ignores the signal.
 */
async function withDeadline(ms, run) {
    const controller = new AbortController();
    let timer;
    const expired = new Promise((_resolve, reject) => {
        timer = setTimeout(() => {
            controller.abort();
            reject(Object.assign(new Error('deadline'), { name: 'TimeoutError' }));
        }, ms);
    });
    try {
        return await Promise.race([run(controller.signal), expired]);
    }
    finally {
        clearTimeout(timer);
    }
}
function failureOf(thrown) {
    const name = thrown instanceof Error ? thrown.name : '';
    return httpFailure(name === 'TimeoutError' || name === 'AbortError' ? 'TIMEOUT' : 'NETWORK');
}
/**
 * The default client over `fetch`, for hosts outside VX (a VX app injects its `throttledFetch` adapter): one exchange,
 * no redirect followed (a 3xx comes back as it is), bounded body, codes only. For a channel's FIXED API host (a
 * connector's own endpoint); a URL a user supplied goes through `guardedHttpClient`.
 */
function fetchHttpClient(fetchImpl = fetch) {
    return {
        async request(request) {
            try {
                return await withDeadline(request.timeoutMs ?? DEFAULT_TIMEOUT_MS, (signal) => fetchOnce(fetchImpl, request, signal));
            }
            catch (thrown) {
                return failureOf(thrown);
            }
        },
    };
}
/** The default guard: the system resolver (A and AAAA, as answered now) and the blocked ranges. */
function defaultAddressGuard(allowPrivate = false) {
    return { allowPrivate, resolve: (hostname) => (0, promises_1.lookup)(hostname, { all: true, verbatim: true }), isBlocked: netGuard_js_1.isBlockedAddress };
}
/** The `lookup` hook of a socket: the addresses it may connect to, judged AT CONNECTION TIME (DNS rebinding included). */
function guardedLookup(guard) {
    return (hostname, options, callback) => {
        const refused = () => callback(Object.assign(new Error('ADDRESS_REFUSED'), { code: 'ADDRESS_REFUSED' }), '', 0);
        if (!guard.allowPrivate && (0, netGuard_js_1.isLocalName)(hostname))
            return refused();
        void (0, netGuard_js_1.checkResolved)(hostname, guard).then((resolved) => {
            if (typeof resolved === 'string')
                return refused();
            const wanted = options.family === 4 || options.family === 6 ? resolved.filter((entry) => entry.family === options.family) : resolved;
            const [first] = wanted;
            if (first === undefined)
                return refused();
            if (options.all === true)
                return callback(null, wanted);
            return callback(null, first.address, first.family);
        });
    };
}
function collect(res, maxBytes, done) {
    const chunks = [];
    let size = 0;
    res.on('data', (chunk) => {
        size += chunk.length;
        if (size > maxBytes)
            res.destroy();
        else
            chunks.push(chunk);
    });
    res.on('error', () => undefined); // an aborted body: `close` follows and reports it (`complete` is false)
    res.on('close', () => {
        if (size > maxBytes)
            return done(httpFailure('BODY_TOO_LARGE'));
        if (!res.complete)
            return done(httpFailure('NETWORK'));
        const headers = {};
        for (const [name, value] of Object.entries(res.headers))
            if (typeof value === 'string')
                headers[name] = value;
        const status = res.statusCode ?? 0;
        done(status >= 300 && status < 400 ? httpFailure('REDIRECT_REFUSED') : { status, body: Buffer.concat(chunks).toString('utf8'), headers });
    });
}
function exchange({ url, request, guard }) {
    return new Promise((resolve) => {
        const timeoutMs = request.timeoutMs ?? DEFAULT_TIMEOUT_MS;
        let deadline;
        const finish = (response) => {
            clearTimeout(deadline);
            resolve(response);
        };
        const transport = url.protocol === 'https:' ? node_https_1.default : node_http_1.default;
        const headers = { ...(request.headers ?? {}) };
        if (request.body !== undefined)
            headers['content-length'] = String(Buffer.byteLength(request.body));
        const options = { method: request.method, headers, lookup: guardedLookup(guard), agent: false, timeout: timeoutMs };
        const req = transport.request(url, options, (res) => collect(res, request.maxBodyBytes ?? DEFAULT_MAX_BODY, finish));
        // Two clocks: the socket's idle timeout (nothing arrives) and a hard deadline (a body dripped one byte at a time).
        const expire = () => {
            req.destroy();
            finish(httpFailure('TIMEOUT'));
        };
        deadline = setTimeout(expire, timeoutMs);
        req.on('timeout', expire);
        req.on('error', (error) => finish(httpFailure(error.code === 'ADDRESS_REFUSED' ? 'ADDRESS_REFUSED' : 'NETWORK')));
        req.end(request.body);
    });
}
/**
 * The client for URLs a USER supplied (RB3 b): the URL validated (`https`, or `http` for an administrator's target; no
 * credentials), a literal IP judged before the request, a name judged in the socket's `lookup` at connection time,
 * no redirect followed, a fresh socket per call. Never throws.
 */
function guardedHttpClient(guard = defaultAddressGuard()) {
    return {
        async request(request) {
            const verdict = (0, netGuard_js_1.validateTargetUrl)(request.url, { admin: guard.allowPrivate });
            if (!verdict.ok)
                return httpFailure(verdict.code);
            const host = verdict.url.hostname.replace(/^\[|\]$/g, '');
            if ((0, node_net_1.isIP)(host) !== 0 && !guard.allowPrivate && guard.isBlocked(host))
                return httpFailure('ADDRESS_REFUSED');
            try {
                return await exchange({ url: verdict.url, request, guard });
            }
            catch {
                return httpFailure('NETWORK');
            }
        },
    };
}
