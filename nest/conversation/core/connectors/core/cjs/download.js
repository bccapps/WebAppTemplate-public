"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_DOWNLOAD_DEADLINE_MS = exports.DEFAULT_DOWNLOAD_DEADLINE_MS = void 0;
Object.defineProperty(exports, "refusedFetch", { enumerable: true, get: function () { return refusedFetch; } });
Object.defineProperty(exports, "boundedFetch", { enumerable: true, get: function () { return boundedFetch; } });
Object.defineProperty(exports, "downloadFile", { enumerable: true, get: function () { return downloadFile; } });
Object.defineProperty(exports, "fileAddressOn", { enumerable: true, get: function () { return fileAddressOn; } });
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// A file a person sent, read on demand by the host (`Connector.fetchAttachment`): the update only NAMES it (`InboundEvent.input.ref`), the bytes come later,
// bounded in size and in time. Shared by every connector that reads files (Discord, WhatsApp, Signal, Slack, Matrix): each one finds the address of the file on its
// own channel and says which hosts it may be on, this module reads it. Never throws; every refusal is a fixed code, never an address or a token.
const delivery_js_1 = require("./delivery.js");
/** The whole of a `fetchAttachment`, ms, when the caller gives none; the ceiling is `MAX_DOWNLOAD_DEADLINE_MS`. */
exports.DEFAULT_DOWNLOAD_DEADLINE_MS = 45_000;
exports.MAX_DOWNLOAD_DEADLINE_MS = 120_000;
const within = (value, max, fallback) => (typeof value === 'number' && Number.isFinite(value) && value >= 1 ? Math.min(Math.floor(value), max) : fallback);
/** A fetch refused for good, under a fixed code. */
function refusedFetch(code) {
    return { ok: false, result: (0, delivery_js_1.failedResult)('permanent', code) };
}
/** `work` against the deadline and the size asked for: late is `TIMEOUT`, a throw is `failureCode`, both transient. Never throws. */
async function boundedFetch(options, ceilingBytes, failureCode, work) {
    const deadline = Date.now() + within(options.deadlineMs, exports.MAX_DOWNLOAD_DEADLINE_MS, exports.DEFAULT_DOWNLOAD_DEADLINE_MS);
    const abort = new AbortController();
    const span = { maxBytes: within(options.maxBytes, ceilingBytes, ceilingBytes), signal: abort.signal, remainingMs: () => Math.max(1, deadline - Date.now()) };
    let timer;
    const late = new Promise((resolve) => {
        timer = setTimeout(() => {
            abort.abort();
            resolve({ ok: false, result: (0, delivery_js_1.failedResult)('transient', 'TIMEOUT') });
        }, span.remainingMs());
    });
    try {
        return await Promise.race([work(span), late]);
    }
    catch {
        return { ok: false, result: (0, delivery_js_1.failedResult)('transient', failureCode) };
    }
    finally {
        clearTimeout(timer);
    }
}
function failureOf(response, nowMs) {
    if (response.error === 'BODY_TOO_LARGE')
        return (0, delivery_js_1.failedResult)('permanent', 'FILE_TOO_LARGE');
    if (response.error !== undefined)
        return (0, delivery_js_1.classifyHttp)(response, nowMs);
    const { status } = response;
    if (status === 401 || status === 403 || status === 404 || status === 410)
        return (0, delivery_js_1.failedResult)('permanent', 'FILE_GONE');
    if (status === 429)
        return (0, delivery_js_1.failedResult)('rateLimited', 'RATE_LIMITED', (0, delivery_js_1.retryAfterMsOf)(response.headers['retry-after'], nowMs));
    return (0, delivery_js_1.failedResult)(status >= 500 || status === 408 ? 'transient' : 'permanent', `HTTP_${status}`);
}
/** The bytes at an address the connector judged. The media type the server answers is not read: what the bytes are is for the host to find out. */
async function downloadFile(http, source, span, nowMs) {
    const response = await http.request({
        method: 'GET', url: source.url, headers: { accept: 'application/octet-stream', ...source.headers }, responseType: 'bytes', maxBodyBytes: span.maxBytes,
        timeoutMs: span.remainingMs(), signal: span.signal, sourceId: source.sourceId, idempotent: true,
    });
    if (response.error !== undefined || response.status !== 200)
        return { ok: false, result: failureOf(response, nowMs) };
    if (!(response.bytes instanceof Uint8Array))
        return refusedFetch('BINARY_UNSUPPORTED');
    return response.bytes.length > span.maxBytes ? refusedFetch('FILE_TOO_LARGE') : { ok: true, bytes: response.bytes, size: response.bytes.length };
}
/** The address of a file when it is https, on one of `hosts`, without a port nor credentials; else null. */
function fileAddressOn(hosts, raw) {
    try {
        const url = new URL(String(raw));
        return url.protocol === 'https:' && url.port === '' && url.username === '' && url.password === '' && hosts.has(url.hostname) ? url.href : null;
    }
    catch {
        return null;
    }
}
