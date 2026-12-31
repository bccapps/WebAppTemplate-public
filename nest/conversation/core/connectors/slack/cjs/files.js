"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.FILE_HOSTS = exports.MAX_DOWNLOAD_BYTES = void 0;
Object.defineProperty(exports, "fetchFile", { enumerable: true, get: function () { return fetchFile; } });
const index_js_1 = require("../../core/cjs/index.js");
const failures_js_1 = require("./failures.js");
const ids_js_1 = require("./ids.js");
/** The ceiling of `fetchAttachment`'s `maxBytes`. */
exports.MAX_DOWNLOAD_BYTES = 25 * 1024 * 1024;
/** The host Slack serves its own files from: the only one a file is fetched at. */
exports.FILE_HOSTS = new Set(['files.slack.com']);
const BLANKS = new Set([9, 10, 13, 32]);
/** Whether the bytes begin (after a BOM and blanks) with `<` or `{`: a page or a JSON error, never audio. */
function isText(bytes) {
    let at = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
    while (BLANKS.has(bytes[at] ?? -1))
        at += 1;
    return bytes[at] === 0x3c || bytes[at] === 0x7b;
}
/** Why this `file` of `files.info` cannot be read, as a code, else its address. */
function addressOf(file, maxBytes) {
    if (file.file_access === 'check_file_info')
        return { code: 'FILE_INFO_REQUIRED' };
    if (file.mode === 'external' || file.is_external === true)
        return { code: 'REMOTE_FILE' };
    if (file.mode === 'tombstone')
        return { code: 'FILE_GONE' };
    // Slack's own AAC copy of the sound (a clip may be recorded as WebM, which few hosts decode); absent while it is being made.
    const copy = (0, index_js_1.fileAddressOn)(exports.FILE_HOSTS, file.aac);
    if (copy !== null)
        return { url: copy };
    if (typeof file.size === 'number' && file.size > maxBytes)
        return { code: 'FILE_TOO_LARGE' };
    const url = (0, index_js_1.fileAddressOn)(exports.FILE_HOSTS, file.url_private_download ?? file.url_private);
    return url === null ? { code: 'BAD_FILE_ADDRESS' } : { url };
}
async function read(api, id, span, clock) {
    const found = await api.fileInfo(id, span);
    if (!found.ok)
        return { ok: false, result: (0, failures_js_1.failureResult)(found) };
    const { file } = found.body;
    if (typeof file !== 'object' || file === null)
        return (0, index_js_1.refusedFetch)('FILE_GONE');
    const at = addressOf(file, span.maxBytes);
    if ('code' in at)
        return (0, index_js_1.refusedFetch)(at.code);
    const fetched = await api.download(at.url, span, clock());
    return fetched.ok && isText(fetched.bytes) ? { ok: false, result: (0, index_js_1.failedResult)('unauthorized', 'FILE_SIGN_IN_PAGE') } : fetched;
}
/** The bytes of the file `ref` names, at most `maxBytes`, within the deadline. Never throws. */
function fetchFile(api, ref, clock, options = {}) {
    return (0, ids_js_1.isFileId)(ref) ? (0, index_js_1.boundedFetch)(options, exports.MAX_DOWNLOAD_BYTES, 'SLACK_ERROR', (span) => read(api, ref, span, clock)) : Promise.resolve((0, index_js_1.refusedFetch)('BAD_FILE_REF'));
}
