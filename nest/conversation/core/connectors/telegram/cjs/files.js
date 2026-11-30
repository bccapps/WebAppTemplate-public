"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TelegramFiles = exports.MAX_DEADLINE_MS = exports.DEFAULT_DOWNLOAD_DEADLINE_MS = exports.MAX_DOWNLOAD_BYTES = void 0;
const index_js_1 = require("../../core/cjs/index.js");
const failures_js_1 = require("./failures.js");
const outbound_js_1 = require("./outbound.js");
const uploads_js_1 = require("./uploads.js");
/** Bot API: a bot downloads files of 20 MB at most (`getFile`). The ceiling of `fetchAttachment`'s `maxBytes`. */
exports.MAX_DOWNLOAD_BYTES = 20 * 1024 * 1024;
/** The whole of a `fetchAttachment` (`getFile` + download), ms, when the caller gives none; the ceiling is `MAX_DEADLINE_MS`. */
exports.DEFAULT_DOWNLOAD_DEADLINE_MS = 45_000;
exports.MAX_DEADLINE_MS = 120_000;
const FILE_ID = /^[\w-]{1,200}$/;
const BOT_NAME = /^[A-Za-z0-9_]{1,64}$/;
const UPLOAD_TIMEOUT_MS = 60_000;
const refused = (code) => ({ result: (0, index_js_1.failedResult)('permanent', code), sent: [] });
function messageIdFrom(outcome) {
    if (!outcome.ok || typeof outcome.result !== 'object' || outcome.result === null)
        return null;
    const id = outcome.result.message_id;
    return typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? String(id) : null;
}
function limitOf(maxBytes) {
    return typeof maxBytes === 'number' && Number.isSafeInteger(maxBytes) && maxBytes >= 1 ? Math.min(maxBytes, exports.MAX_DOWNLOAD_BYTES) : exports.MAX_DOWNLOAD_BYTES;
}
function deadlineOf(deadlineMs) {
    return typeof deadlineMs === 'number' && Number.isFinite(deadlineMs) && deadlineMs >= 1 ? Math.min(deadlineMs, exports.MAX_DEADLINE_MS) : exports.DEFAULT_DOWNLOAD_DEADLINE_MS;
}
/**
 * `work` against a hard deadline: its answer, or `undefined` when the time ran out (the late answer is dropped). At the deadline the
 * `abort` of the work's own signal is fired too, so an HTTP exchange the caller gave up on is closed, not left reading.
 */
async function before(work, ms, abort) {
    let timer;
    const expired = new Promise((resolve) => {
        timer = setTimeout(() => {
            abort.abort();
            resolve(undefined);
        }, ms);
    });
    try {
        return await Promise.race([work, expired]);
    }
    finally {
        clearTimeout(timer);
    }
}
class TelegramFiles {
    #api;
    #options;
    constructor(api, options) {
        this.#api = api;
        this.#options = options;
    }
    /** `getMe`: the bot behind the token. Refused when Telegram's id is not the token's own, or the account is not a bot. */
    async getMe() {
        const outcome = await this.#api.call('getMe', {}, { lane: 'admin' });
        if (!outcome.ok)
            return { ok: false, result: (0, failures_js_1.failureResult)(outcome) };
        const bot = typeof outcome.result === 'object' && outcome.result !== null ? outcome.result : {};
        if (typeof bot.id !== 'number' || !Number.isSafeInteger(bot.id) || bot.is_bot !== true)
            return { ok: false, result: (0, index_js_1.failedResult)('permanent', 'NOT_A_BOT') };
        if (String(bot.id) !== this.#api.instance)
            return { ok: false, result: (0, index_js_1.failedResult)('permanent', 'BOT_ID_MISMATCH') };
        const { username } = bot;
        return { ok: true, id: String(bot.id), username: typeof username === 'string' && BOT_NAME.test(username) ? username : null };
    }
    /** The bytes of the file `ref` (a `file_id` of an update, `InboundEvent.input.ref`), at most `maxBytes`, within the deadline. Never throws. */
    async fetchAttachment(ref, options = {}) {
        if (typeof ref !== 'string' || !FILE_ID.test(ref))
            return { ok: false, result: (0, index_js_1.failedResult)('permanent', 'BAD_FILE_REF') };
        const deadline = deadlineOf(options.deadlineMs);
        const abort = new AbortController();
        try {
            const done = await before(this.#fetch(ref, limitOf(options.maxBytes), { deadline, startedAt: Date.now(), signal: abort.signal }), deadline, abort);
            return done ?? { ok: false, result: (0, index_js_1.failedResult)('transient', 'TIMEOUT') };
        }
        catch {
            return { ok: false, result: (0, index_js_1.failedResult)('transient', 'TELEGRAM_ERROR') };
        }
    }
    async #fetch(ref, maxBytes, clock) {
        const { deadline, startedAt, signal } = clock;
        const located = await this.#api.call('getFile', { file_id: ref }, { lane: 'file', timeoutMs: Math.min(deadline, 15_000) });
        if (!located.ok)
            return { ok: false, result: (0, failures_js_1.failureResult)(located) };
        const info = typeof located.result === 'object' && located.result !== null ? located.result : {};
        const { file_path: path, file_size: declared } = info;
        if (typeof path !== 'string')
            return { ok: false, result: (0, index_js_1.failedResult)('permanent', 'BAD_FILE_PATH') };
        if (typeof declared === 'number' && declared > maxBytes)
            return { ok: false, result: (0, index_js_1.failedResult)('permanent', 'FILE_TOO_LARGE') };
        const remaining = deadline - (Date.now() - startedAt);
        if (remaining < 1)
            return { ok: false, result: (0, index_js_1.failedResult)('transient', 'TIMEOUT') };
        const got = await this.#api.download(path, { maxBytes, timeoutMs: remaining, signal });
        if (!got.ok)
            return { ok: false, result: (0, failures_js_1.downloadFailureResult)(got) };
        if (got.bytes.length > maxBytes)
            return { ok: false, result: (0, index_js_1.failedResult)('permanent', 'FILE_TOO_LARGE') };
        return { ok: true, bytes: got.bytes, size: got.bytes.length };
    }
    /** One file to one chat. Refused before any call (`FILE_TOO_LARGE`, `FILE_EMPTY`, `BAD_ADDRESS`, a wrong photo or voice type…). `sent` = the message id. */
    async sendFile(target, file, options = {}) {
        const chatId = (0, outbound_js_1.chatIdOf)(target.address);
        if (chatId === null)
            return refused('BAD_ADDRESS');
        const prepared = (0, uploads_js_1.prepareUpload)(chatId, file, options, { maxBytes: this.#maxUpload(), redact: this.#options.redact });
        if (typeof prepared === 'string')
            return refused(prepared);
        const outcome = await this.#api.upload(prepared.method, prepared.body, { lane: 'send', timeoutMs: UPLOAD_TIMEOUT_MS });
        if (!outcome.ok)
            return { result: (0, failures_js_1.failureResult)(outcome), sent: [] };
        const ref = messageIdFrom(outcome);
        return { result: (0, index_js_1.sentResult)(), sent: ref === null ? [] : [ref] };
    }
    #maxUpload() {
        const { maxUploadBytes } = this.#options;
        return typeof maxUploadBytes === 'number' && Number.isSafeInteger(maxUploadBytes) && maxUploadBytes >= 1 ? Math.min(maxUploadBytes, uploads_js_1.MAX_UPLOAD_BYTES) : uploads_js_1.MAX_UPLOAD_BYTES;
    }
    /** True when a `FilePort` was given: the files of a plan are then sent (else the plan's text goes alone, `ATTACHMENTS_SKIPPED`). */
    get sendsAttachments() {
        return this.#options.files !== undefined;
    }
    /** The plan's attachments checked before anything is sent: their number and declared sizes. A refusal code, or null. */
    attachmentProblem(attachments) {
        if (attachments.length > uploads_js_1.MAX_ATTACHMENTS)
            return 'TOO_MANY_ATTACHMENTS';
        return attachments.some((attachment) => !(attachment.size <= this.#maxUpload())) ? 'FILE_TOO_LARGE' : null;
    }
    /**
     * Reads the plan's attachments through the port, ALL of them and BEFORE anything is sent: a port failure then fails the whole
     * plan with nothing sent, so a retry never sends the text twice. Each read is given `min(declared size, cap)`; a file that is
     * not bytes, is empty, is larger than the cap or larger than the plan declared (`FILE_SIZE_MISMATCH`: the port is the host's,
     * its answer is checked, not trusted) is refused here. Returns the files in order, or the failure.
     */
    async readAttachments(attachments) {
        const port = this.#options.files;
        const files = [];
        if (port === undefined)
            return files;
        for (const attachment of attachments) {
            const file = await this.#read(port, attachment);
            if (!('bytes' in file))
                return file;
            files.push(file);
        }
        return files;
    }
    /** Sends files already read (`readAttachments`), in order, to `target` (each a photo or a document); the refs sent so far come back with a failure. */
    async sendFiles(target, files) {
        const sent = [];
        for (const file of files) {
            const outcome = await this.sendFile(target, file);
            sent.push(...outcome.sent);
            if (outcome.result.status === 'failed')
                return { result: outcome.result, sent };
        }
        return { result: (0, index_js_1.sentResult)(), sent };
    }
    async #read(port, attachment) {
        const cap = this.#maxUpload();
        let found;
        try {
            found = await port.read(attachment.ref, { maxBytes: Math.max(0, Math.min(attachment.size, cap)) });
        }
        catch {
            return (0, index_js_1.failedResult)('transient', 'FILE_READ_FAILED');
        }
        if (found === undefined)
            return (0, index_js_1.failedResult)('permanent', 'FILE_NOT_FOUND');
        const { bytes } = found;
        if (!(bytes instanceof Uint8Array))
            return (0, index_js_1.failedResult)('permanent', 'BAD_FILE');
        if (bytes.length > attachment.size)
            return (0, index_js_1.failedResult)('permanent', 'FILE_SIZE_MISMATCH');
        if (bytes.length > cap)
            return (0, index_js_1.failedResult)('permanent', 'FILE_TOO_LARGE');
        if (bytes.length === 0)
            return (0, index_js_1.failedResult)('permanent', 'FILE_EMPTY');
        return { bytes, name: attachment.name, mime: attachment.mime };
    }
}
Object.defineProperty(exports, "TelegramFiles", { enumerable: true, get: function () { return TelegramFiles; } });
