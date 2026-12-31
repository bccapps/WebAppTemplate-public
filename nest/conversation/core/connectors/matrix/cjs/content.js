"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_CONTENT_BYTES = void 0;
Object.defineProperty(exports, "textContent", { enumerable: true, get: function () { return textContent; } });
Object.defineProperty(exports, "silentContent", { enumerable: true, get: function () { return silentContent; } });
Object.defineProperty(exports, "noticeContent", { enumerable: true, get: function () { return noticeContent; } });
Object.defineProperty(exports, "fitted", { enumerable: true, get: function () { return fitted; } });
Object.defineProperty(exports, "inThread", { enumerable: true, get: function () { return inThread; } });
Object.defineProperty(exports, "editContent", { enumerable: true, get: function () { return editContent; } });
Object.defineProperty(exports, "fittedEdit", { enumerable: true, get: function () { return fittedEdit; } });
const html_js_1 = require("./html.js");
/** A Matrix event is 65 536 bytes at most as the homeserver stores it (spec « Size limits »); the content keeps a margin. */
exports.MAX_CONTENT_BYTES = 60_000;
const HTML_FORMAT = 'org.matrix.custom.html';
const bytesOf = (content) => Buffer.byteLength(JSON.stringify(content), 'utf8');
/** The message of one chunk: html sanitised with its plain body, or plain text alone. */
function textContent(chunk, markup) {
    if (markup !== 'html')
        return { msgtype: 'm.text', body: (0, html_js_1.neutraliseRoomPing)(chunk), 'm.mentions': {} };
    const formatted = (0, html_js_1.sanitizeMatrixHtml)(chunk);
    return { msgtype: 'm.text', body: (0, html_js_1.htmlToPlain)(formatted), format: HTML_FORMAT, formatted_body: formatted, 'm.mentions': {} };
}
/** The same content without a sound: `m.notice`, which the push rules every account starts with never notify (`.m.rule.suppress_notices`). */
function silentContent(content) {
    return { ...content, msgtype: 'm.notice' };
}
/** A fixed notice of the host (an encrypted room is refused): `m.notice`, plain, never a ping. */
function noticeContent(text) {
    return { msgtype: 'm.notice', body: (0, html_js_1.neutraliseRoomPing)(text), 'm.mentions': {} };
}
/** Without its html when it is too large; null when even the plain body is (the chunk is refused, `TEXT_TOO_LONG`). */
function fitted(content) {
    if (bytesOf(content) <= exports.MAX_CONTENT_BYTES)
        return content;
    const { format: _format, formatted_body: _formatted, ...plain } = content;
    return bytesOf(plain) <= exports.MAX_CONTENT_BYTES ? plain : null;
}
/** A new message in the channel's own thread (`ChannelTarget.thread` = the thread's root event). */
function inThread(content, root) {
    return root === undefined ? content : { ...content, 'm.relates_to': { rel_type: 'm.thread', event_id: root, is_falling_back: true } };
}
/** The edit of `original` to `next` (spec « Event replacements »): `* ` fallback for clients that do not edit, `m.new_content` for those that do. */
function editContent(original, next) {
    const fallback = {
        msgtype: next.msgtype, body: `* ${next.body}`, 'm.mentions': {},
        ...(next.formatted_body === undefined ? {} : { format: HTML_FORMAT, formatted_body: `* ${next.formatted_body}` }),
    };
    return { ...fallback, 'm.new_content': next, 'm.relates_to': { rel_type: 'm.replace', event_id: original } };
}
/** An edit that fits: with html if it can, else plain throughout; null when even that is too large. */
function fittedEdit(original, next) {
    const full = editContent(original, next);
    if (bytesOf(full) <= exports.MAX_CONTENT_BYTES)
        return full;
    const { format: _format, formatted_body: _formatted, ...bare } = next;
    const lighter = editContent(original, bare);
    return bytesOf(lighter) <= exports.MAX_CONTENT_BYTES ? lighter : null;
}
