"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.attachmentRefOf = exports.MAX_DOWNLOAD_BYTES = void 0;
Object.defineProperty(exports, "mediaOf", { enumerable: true, get: function () { return mediaOf; } });
Object.defineProperty(exports, "parseAttachmentRef", { enumerable: true, get: function () { return parseAttachmentRef; } });
Object.defineProperty(exports, "fetchMedia", { enumerable: true, get: function () { return fetchMedia; } });
const index_js_1 = require("../../core/cjs/index.js");
const api_js_1 = require("./api.js");
/** The ceiling of `fetchAttachment`'s `maxBytes`. */
exports.MAX_DOWNLOAD_BYTES = 25 * 1024 * 1024;
/** A server name (DNS name, IPv4 or bracketed IPv6, optional port): it starts with a letter, a digit or `[`, so it is never `.` or `..`. */
const SERVER = String.raw `(?:[A-Za-z0-9][A-Za-z0-9.-]{0,229}|\[[0-9A-Fa-f:.]{2,45}\])(?::\d{1,5})?`;
/** Spec « Matrix Content URIs »: the media id is `[A-Za-z0-9_-]` only. */
const MEDIA_ID = String.raw `[A-Za-z0-9_-]{1,255}`;
const MXC = new RegExp(`^mxc://(${SERVER})/(${MEDIA_ID})$`);
const REF = new RegExp(`^mxc:(0|[1-9]\\d{0,14}):(${SERVER})/(${MEDIA_ID})$`);
/** The two parts of an `mxc://` URI, or null. */
function mediaOf(url) {
    const match = typeof url === 'string' ? MXC.exec(url) : null;
    return match === null ? null : { serverName: match[1] ?? '', mediaId: match[2] ?? '' };
}
/** `mxc:<declared size, 0 when unknown>:<server>/<media id>`. */
const attachmentRefOf = (size, { serverName, mediaId }) => `mxc:${size}:${serverName}/${mediaId}`;
Object.defineProperty(exports, "attachmentRefOf", { enumerable: true, get: function () { return attachmentRefOf; } });
function parseAttachmentRef(ref) {
    const match = typeof ref === 'string' ? REF.exec(ref) : null;
    return match === null ? null : { size: Number(match[1]), serverName: match[2] ?? '', mediaId: match[3] ?? '' };
}
/** The bytes of a file a person sent (`InboundEvent.input.ref`), at most `maxBytes`, within the deadline. */
async function fetchMedia(api, ref, nowMs, options = {}) {
    const at = parseAttachmentRef(ref);
    if (at === null)
        return (0, index_js_1.refusedFetch)('BAD_FILE_REF');
    const path = `/_matrix/client/v1/media/download/${(0, api_js_1.seg)(at.serverName)}/${(0, api_js_1.seg)(at.mediaId)}`;
    return (0, index_js_1.boundedFetch)(options, exports.MAX_DOWNLOAD_BYTES, 'MATRIX_ERROR', async (span) => (at.size > span.maxBytes ? (0, index_js_1.refusedFetch)('FILE_TOO_LARGE') : api.download(path, span, nowMs)));
}
