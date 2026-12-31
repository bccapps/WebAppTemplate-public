"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SignalFiles = exports.attachmentRefOf = exports.isAttachmentId = exports.replyBytesOf = exports.MAX_DOWNLOAD_BYTES = void 0;
Object.defineProperty(exports, "parseAttachmentRef", { enumerable: true, get: function () { return parseAttachmentRef; } });
const index_js_1 = require("../../core/cjs/index.js");
/** The ceiling of `fetchAttachment`'s `maxBytes` (a voice message of 5 minutes is about 3 MiB). */
exports.MAX_DOWNLOAD_BYTES = 10 * 1024 * 1024;
/** Room for the JSON around the base64 data. */
const ENVELOPE_BYTES = 4096;
/** The longest answer line `getAttachment` is allowed for a file of `maxBytes`: its base64 and the envelope. */
const replyBytesOf = (maxBytes) => Math.ceil(maxBytes / 3) * 4 + ENVELOPE_BYTES;
Object.defineProperty(exports, "replyBytesOf", { enumerable: true, get: function () { return replyBytesOf; } });
/** signal-cli's stored attachment id (`[A-Za-z0-9_.-]`, often with an extension): never a path. */
const ATTACHMENT_ID = /^(?!.*\.\.)[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$/;
const REF = /^att:(0|[1-9]\d{0,14}):([^:]+)$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const isAttachmentId = (value) => typeof value === 'string' && ATTACHMENT_ID.test(value);
Object.defineProperty(exports, "isAttachmentId", { enumerable: true, get: function () { return isAttachmentId; } });
/** `att:<declared size, 0 when unknown>:<attachment id>`. */
const attachmentRefOf = (size, id) => `att:${size}:${id}`;
Object.defineProperty(exports, "attachmentRefOf", { enumerable: true, get: function () { return attachmentRefOf; } });
function parseAttachmentRef(ref) {
    const match = typeof ref === 'string' ? REF.exec(ref) : null;
    const id = match?.[2];
    return match === null || !(0, exports.isAttachmentId)(id) ? null : { size: Number(match[1]), id };
}
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const failed = (failure, code) => ({ ok: false, result: (0, index_js_1.failedResult)(failure, code) });
function transportFailure(code) {
    if (code === 'UNSAFE_ENDPOINT')
        return failed('unauthorized', 'ENDPOINT_UNSAFE');
    return failed('transient', code === 'TIMEOUT' ? 'TIMEOUT' : 'DAEMON_UNREACHABLE');
}
/** The daemon's `error`: its code only (-1 is a user error, here an unknown attachment), never its message. */
function errorFailure(error) {
    if (error.code === -1)
        return (0, index_js_1.refusedFetch)('FILE_GONE');
    if (error.code === -32601)
        return (0, index_js_1.refusedFetch)('DAEMON_INCOMPATIBLE');
    return error.code === -32602 ? failed('unauthorized', 'ACCOUNT_INVALID') : failed('transient', 'DAEMON_ERROR');
}
function bytesOf(data, maxBytes) {
    if (typeof data !== 'string' || data.length % 4 !== 0 || !BASE64.test(data))
        return failed('transient', 'DAEMON_ERROR');
    if (data.length > Math.ceil(maxBytes / 3) * 4)
        return (0, index_js_1.refusedFetch)('FILE_TOO_LARGE');
    const bytes = new Uint8Array(Buffer.from(data, 'base64'));
    return bytes.length > maxBytes ? (0, index_js_1.refusedFetch)('FILE_TOO_LARGE') : { ok: true, bytes, size: bytes.length };
}
function readReply(reply, maxBytes) {
    if (!reply.ok)
        return transportFailure(reply.code);
    const parsed = JSON.parse(reply.line);
    if (!isRecord(parsed))
        return failed('transient', 'DAEMON_ERROR');
    if (isRecord(parsed.error))
        return errorFailure(parsed.error);
    return bytesOf(isRecord(parsed.result) ? parsed.result.data : undefined, maxBytes);
}
class SignalFiles {
    #o;
    constructor(options) {
        this.#o = options;
    }
    /** The bytes of a file a person sent (`InboundEvent.input.ref`), at most `maxBytes`, within the deadline. */
    async fetch(ref, options = {}) {
        const at = parseAttachmentRef(ref);
        if (at === null)
            return (0, index_js_1.refusedFetch)('BAD_FILE_REF');
        return (0, index_js_1.boundedFetch)(options, exports.MAX_DOWNLOAD_BYTES, 'SIGNAL_ERROR', (span) => this.#fetch(at, span));
    }
    async #fetch(at, span) {
        if (at.size > span.maxBytes)
            return (0, index_js_1.refusedFetch)('FILE_TOO_LARGE');
        const params = { ...(this.#o.accountParam ? { account: this.#o.account } : {}), id: at.id, recipient: this.#o.selfUuid };
        const reply = await this.#o.transport.call({ method: 'getAttachment', params, timeoutMs: span.remainingMs(), maxReplyBytes: (0, exports.replyBytesOf)(span.maxBytes) });
        return readReply(reply, span.maxBytes);
    }
}
Object.defineProperty(exports, "SignalFiles", { enumerable: true, get: function () { return SignalFiles; } });
