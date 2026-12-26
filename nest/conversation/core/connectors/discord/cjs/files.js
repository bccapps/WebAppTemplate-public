"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DiscordFiles = exports.FILE_HOSTS = exports.MAX_DEADLINE_MS = exports.DEFAULT_DOWNLOAD_DEADLINE_MS = exports.MAX_DOWNLOAD_BYTES = exports.MAX_FILES = exports.MAX_UPLOAD_BYTES = void 0;
const index_js_1 = require("../../core/cjs/index.js");
const failures_js_1 = require("./failures.js");
const ids_js_1 = require("./ids.js");
/** Discord's default limit of a file a bot sends: 10 MiB (docs.discord.com reference, « Uploading Files »); the files of one message stay under it together. */
exports.MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
/** Files of one message, and of one plan. */
exports.MAX_FILES = 10;
/** The ceiling of `fetchAttachment`'s `maxBytes`. */
exports.MAX_DOWNLOAD_BYTES = 25 * 1024 * 1024;
/** The whole of a `fetchAttachment` (the message, then the file), ms, when the caller gives none; the ceiling is `MAX_DEADLINE_MS`. */
exports.DEFAULT_DOWNLOAD_DEADLINE_MS = 45_000;
exports.MAX_DEADLINE_MS = 120_000;
/** The hosts Discord serves attachments from: the only ones a file is fetched at. */
exports.FILE_HOSTS = new Set(['cdn.discordapp.com', 'media.discordapp.net']);
const refused = (code) => ({ ok: false, result: (0, index_js_1.failedResult)('permanent', code) });
const within = (value, max, fallback) => (typeof value === 'number' && Number.isFinite(value) && value >= 1 ? Math.min(Math.floor(value), max) : fallback);
/** The address of a file when it is one of Discord's own, else null. */
function fileUrlOf(raw) {
    try {
        const url = new URL(String(raw));
        return url.protocol === 'https:' && url.port === '' && url.username === '' && url.password === '' && exports.FILE_HOSTS.has(url.hostname) ? url.href : null;
    }
    catch {
        return null;
    }
}
/** The entry of the message that is the file asked for. */
function entryOf(message, attachment) {
    const list = Array.isArray(message.attachments) ? message.attachments : [];
    const found = list.find((one) => typeof one === 'object' && one !== null && one.id === attachment);
    return found ?? null;
}
function downloadFailure(response, nowMs) {
    if (response.error === 'BODY_TOO_LARGE')
        return (0, index_js_1.failedResult)('permanent', 'FILE_TOO_LARGE');
    if (response.error !== undefined)
        return (0, index_js_1.classifyHttp)(response, nowMs);
    const { status } = response;
    if (status === 401 || status === 403 || status === 404)
        return (0, index_js_1.failedResult)('permanent', 'FILE_GONE');
    if (status === 429)
        return (0, index_js_1.failedResult)('rateLimited', 'RATE_LIMITED', (0, index_js_1.retryAfterMsOf)(response.headers['retry-after'], nowMs));
    return (0, index_js_1.failedResult)(status >= 500 || status === 408 ? 'transient' : 'permanent', `HTTP_${status}`);
}
class DiscordFiles {
    #o;
    #http;
    constructor(options) {
        this.#o = options;
        this.#http = (0, index_js_1.safeHttpClient)(options.http);
    }
    /** True when a `FilePort` was given: the files of a plan are then sent (else its text goes alone, `ATTACHMENTS_SKIPPED`). */
    get sends() {
        return this.#o.files !== undefined;
    }
    /** What is wrong with a plan's files before anything is read or sent (their number, their declared sizes), or null. */
    problem(attachments) {
        if (attachments.length > exports.MAX_FILES)
            return 'TOO_MANY_ATTACHMENTS';
        return attachments.some(({ size }) => !(size <= exports.MAX_UPLOAD_BYTES)) ? 'FILE_TOO_LARGE' : null;
    }
    /** The multipart messages of a plan's files, all read BEFORE anything is sent; the failure of the first that cannot be. */
    async prepare(attachments) {
        const { files: port } = this.#o;
        if (port === undefined || attachments.length === 0)
            return [];
        const files = await (0, index_js_1.readPlanFiles)(port, attachments, exports.MAX_UPLOAD_BYTES);
        return Array.isArray(files) ? this.bodies(files) : files;
    }
    /** Files already in hand as multipart messages: as many in one as `MAX_UPLOAD_BYTES` and `MAX_FILES` take. A file that is empty, not bytes or too large refuses them all. */
    bodies(files) {
        const groups = [];
        let room = 0;
        for (const file of files) {
            if (!(file.bytes instanceof Uint8Array))
                return (0, index_js_1.failedResult)('permanent', 'BAD_FILE');
            if (file.bytes.length === 0)
                return (0, index_js_1.failedResult)('permanent', 'FILE_EMPTY');
            if (file.bytes.length > exports.MAX_UPLOAD_BYTES)
                return (0, index_js_1.failedResult)('permanent', 'FILE_TOO_LARGE');
            if (file.bytes.length > room || (groups[groups.length - 1]?.length ?? 0) >= exports.MAX_FILES) {
                groups.push([]);
                room = exports.MAX_UPLOAD_BYTES;
            }
            groups[groups.length - 1]?.push(file);
            room -= file.bytes.length;
        }
        const bodies = groups.map((group) => this.#bodyOf(group));
        return bodies.some((body) => body === null) ? (0, index_js_1.failedResult)('transient', 'UPLOAD_FAILED') : bodies;
    }
    #bodyOf(files) {
        const parts = files.map((file, at) => ({ field: `files[${at}]`, file, name: (0, index_js_1.fileNameOf)(file.name, this.#o.redact) }));
        const payload = { attachments: parts.map(({ name }, id) => ({ id, filename: name })), allowed_mentions: { parse: [] } };
        return (0, index_js_1.multipartBody)([['payload_json', JSON.stringify(payload)]], parts);
    }
    /** The bytes of a file a person sent (`InboundEvent.input.ref`), at most `maxBytes`, within the deadline. Never throws. */
    async fetch(ref, options = {}) {
        const at = (0, ids_js_1.parseAttachmentRef)(ref);
        if (at === null)
            return refused('BAD_FILE_REF');
        const deadline = Date.now() + within(options.deadlineMs, exports.MAX_DEADLINE_MS, exports.DEFAULT_DOWNLOAD_DEADLINE_MS);
        const maxBytes = within(options.maxBytes, exports.MAX_DOWNLOAD_BYTES, exports.MAX_DOWNLOAD_BYTES);
        const abort = AbortSignal.timeout(Math.max(1, deadline - Date.now()));
        const late = new Promise((resolve) => abort.addEventListener('abort', () => resolve({ ok: false, result: (0, index_js_1.failedResult)('transient', 'TIMEOUT') }), { once: true }));
        return Promise.race([this.#fetch(at, maxBytes, deadline, abort).catch(() => ({ ok: false, result: (0, index_js_1.failedResult)('transient', 'DISCORD_ERROR') })), late]);
    }
    async #fetch(at, maxBytes, deadline, signal) {
        const found = await this.#o.api.message(at.channel, at.message, Math.min(15_000, Math.max(1, deadline - Date.now())));
        if (!found.ok)
            return { ok: false, result: (0, failures_js_1.failureResult)(found, this.#o.clock()) };
        const entry = entryOf(found.body, at.attachment);
        if (entry === null)
            return refused('FILE_GONE');
        if (typeof entry.size === 'number' && entry.size > maxBytes)
            return refused('FILE_TOO_LARGE');
        const url = fileUrlOf(entry.url);
        if (url === null)
            return refused('BAD_FILE_ADDRESS');
        const remaining = deadline - Date.now();
        if (remaining < 1)
            return { ok: false, result: (0, index_js_1.failedResult)('transient', 'TIMEOUT') };
        const response = await this.#http.request({
            method: 'GET', url, headers: { accept: 'application/octet-stream' }, responseType: 'bytes', maxBodyBytes: maxBytes, timeoutMs: remaining, signal, sourceId: this.#o.sourceId, idempotent: true,
        });
        if (response.error !== undefined || response.status !== 200)
            return { ok: false, result: downloadFailure(response, this.#o.clock()) };
        if (!(response.bytes instanceof Uint8Array))
            return refused('BINARY_UNSUPPORTED');
        return response.bytes.length > maxBytes ? refused('FILE_TOO_LARGE') : { ok: true, bytes: response.bytes, size: response.bytes.length };
    }
}
Object.defineProperty(exports, "DiscordFiles", { enumerable: true, get: function () { return DiscordFiles; } });
