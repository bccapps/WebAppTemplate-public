"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.mimeOf = exports.fileNameOf = exports.MAX_ATTACHMENTS = exports.MAX_CAPTION_CHARS = exports.MAX_PHOTO_BYTES = exports.MAX_UPLOAD_BYTES = void 0;
Object.defineProperty(exports, "prepareUpload", { enumerable: true, get: function () { return prepareUpload; } });
const index_js_1 = require("../../core/cjs/index.js");
Object.defineProperty(exports, "fileNameOf", { enumerable: true, get: function () { return index_js_1.fileNameOf; } });
Object.defineProperty(exports, "mimeOf", { enumerable: true, get: function () { return index_js_1.mimeOf; } });
const outbound_js_1 = require("./outbound.js");
const updates_js_1 = require("./updates.js");
/** Bot API: `sendDocument`, `sendVoice` and `sendAudio` take a file of 50 MB at most (checked 2026-11-30, core.telegram.org/bots/api#sending-files). */
exports.MAX_UPLOAD_BYTES = 50_000_000;
/** Bot API: a photo upload is 10 MB at most (and width + height <= 10000, ratio <= 20: Telegram answers `BAD_FILE`, sent as a document instead). */
exports.MAX_PHOTO_BYTES = 10_000_000;
/** Bot API: a caption is 0-1024 characters. */
exports.MAX_CAPTION_CHARS = 1024;
/** Files one plan may carry out through the port (the plan's own limits are the core's; this is a belt). */
exports.MAX_ATTACHMENTS = 10;
const PHOTO_TYPES = ['image/png', 'image/jpeg'];
/** What Telegram shows as a voice message: OGG with Opus, MP3 or M4A. */
const VOICE_TYPES = ['audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/m4a'];
const METHODS = { photo: 'sendPhoto', document: 'sendDocument', voice: 'sendVoice' };
const FIELDS = { photo: 'photo', document: 'document', voice: 'voice' };
/** The kind a file goes as, or the code of why it cannot. */
function kindOf(file, wanted) {
    const size = file.bytes.length;
    const mime = (0, index_js_1.mimeOf)(file.mime);
    const photoFits = PHOTO_TYPES.includes(mime) && size <= exports.MAX_PHOTO_BYTES;
    if (wanted === undefined || wanted === 'auto')
        return photoFits ? 'photo' : 'document';
    if (wanted === 'photo')
        return !PHOTO_TYPES.includes(mime) ? 'BAD_PHOTO_TYPE' : photoFits ? 'photo' : 'FILE_TOO_LARGE';
    if (wanted === 'voice')
        return VOICE_TYPES.includes(mime) ? 'voice' : 'BAD_VOICE_TYPE';
    return 'document';
}
/** The text fields beside the file: chat, the message answered, the caption, the length of a voice note. */
function fieldsOf(chatId, kind, options, redact) {
    const fields = [['chat_id', String(chatId)]];
    const replyTo = options.replyTo === undefined ? null : (0, outbound_js_1.messageIdOf)(options.replyTo);
    if (replyTo !== null)
        fields.push(['reply_parameters', JSON.stringify({ message_id: replyTo, allow_sending_without_reply: true })]);
    const caption = options.caption === undefined ? '' : (0, updates_js_1.boundText)(redact(options.caption), exports.MAX_CAPTION_CHARS);
    if (caption !== '')
        fields.push(['caption', caption]);
    const { durationSec } = options;
    if (kind === 'voice' && typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec > 0)
        fields.push(['duration', String(Math.min(Math.round(durationSec), 86_400))]);
    if (options.silent === true)
        fields.push(['disable_notification', 'true']);
    return fields;
}
/**
 * One upload ready to send, or the code of the first thing wrong with it: no bytes (`BAD_FILE`), empty (`FILE_EMPTY`), larger than
 * `limits.maxBytes` (`FILE_TOO_LARGE`, judged BEFORE anything is built), a photo or voice note of the wrong type or size.
 */
function prepareUpload(chatId, file, options, limits) {
    if (!(file.bytes instanceof Uint8Array))
        return 'BAD_FILE';
    if (file.bytes.length === 0)
        return 'FILE_EMPTY';
    if (file.bytes.length > Math.min(limits.maxBytes, exports.MAX_UPLOAD_BYTES))
        return 'FILE_TOO_LARGE';
    const kind = kindOf(file, options.as);
    if (!Object.hasOwn(METHODS, kind))
        return kind;
    const fileKind = kind;
    const body = (0, index_js_1.multipartBody)(fieldsOf(chatId, fileKind, options, limits.redact), [{ field: FIELDS[fileKind], file, name: (0, index_js_1.fileNameOf)(file.name, limits.redact) }]);
    return body === null ? 'UPLOAD_FAILED' : { method: METHODS[fileKind], body };
}
