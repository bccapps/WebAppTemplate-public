"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.FILE_HOSTS = exports.MAX_DOWNLOAD_BYTES = void 0;
Object.defineProperty(exports, "fetchMedia", { enumerable: true, get: function () { return fetchMedia; } });
const index_js_1 = require("../../core/cjs/index.js");
const ids_js_1 = require("./ids.js");
/** The largest audio WhatsApp accepts (16 MB), the ceiling of `fetchAttachment`'s `maxBytes`. */
exports.MAX_DOWNLOAD_BYTES = 16 * 1024 * 1024;
/** The host Meta's media addresses are on: the only one a file is fetched at. */
exports.FILE_HOSTS = new Set(['lookaside.fbsbx.com']);
/** The size Meta declares (`file_size`: a number, or its digits), or 0 when it says none. */
function declaredSize(value) {
    const size = typeof value === 'string' && /^\d{1,15}$/.test(value) ? Number(value) : value;
    return typeof size === 'number' && Number.isFinite(size) ? size : 0;
}
async function read(api, id, span) {
    const found = await api.media(id, span);
    if (!found.ok)
        return found;
    if (declaredSize(found.media.file_size) > span.maxBytes)
        return (0, index_js_1.refusedFetch)('FILE_TOO_LARGE');
    const url = (0, index_js_1.fileAddressOn)(exports.FILE_HOSTS, found.media.url);
    return url === null ? (0, index_js_1.refusedFetch)('BAD_FILE_ADDRESS') : api.download(url, span);
}
/** The bytes of the media `ref` names, at most `maxBytes`, within the deadline. Never throws. */
function fetchMedia(api, ref, options = {}) {
    return (0, ids_js_1.isMediaId)(ref) ? (0, index_js_1.boundedFetch)(options, exports.MAX_DOWNLOAD_BYTES, 'WHATSAPP_ERROR', (span) => read(api, ref, span)) : Promise.resolve((0, index_js_1.refusedFetch)('BAD_FILE_REF'));
}
