"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_ATTACHMENTS = exports.MAX_CAPTION_CHARS = exports.MAX_PHOTO_BYTES = exports.MAX_UPLOAD_BYTES = void 0;
Object.defineProperty(exports, "mimeOf", { enumerable: true, get: function () { return mimeOf; } });
Object.defineProperty(exports, "fileNameOf", { enumerable: true, get: function () { return fileNameOf; } });
Object.defineProperty(exports, "prepareUpload", { enumerable: true, get: function () { return prepareUpload; } });
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// Outgoing files: what may be uploaded (size caps, photo / document / voice choice), a file name and a caption made safe, and the
// multipart body built from bytes. Pure: nothing here calls the network or sees the token. The connector REFUSES (a permanent
// code, no call) a file past a cap rather than cut or send half of it.
const node_crypto_1 = require("node:crypto");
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
const NAME_MAX = 100;
const PHOTO_TYPES = ['image/png', 'image/jpeg'];
/** What Telegram shows as a voice message: OGG with Opus, MP3 or M4A. */
const VOICE_TYPES = ['audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/m4a'];
const MIME = /^[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]{0,126}\/[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]{0,126}$/;
const FALLBACK_MIME = 'application/octet-stream';
const METHODS = { photo: 'sendPhoto', document: 'sendDocument', voice: 'sendVoice' };
const FIELDS = { photo: 'photo', document: 'document', voice: 'voice' };
/** A media type of the right shape (lower case), else `application/octet-stream`. */
function mimeOf(raw) {
    return typeof raw === 'string' && MIME.test(raw.trim()) ? raw.trim().toLowerCase() : FALLBACK_MIME;
}
/**
 * A file name that cannot break a header or a path: masked of secrets, reduced to its last path segment, anything but
 * `[A-Za-z0-9._ -]` replaced by `_`, no leading dot, 100 characters at most; `file` when nothing is left.
 */
function fileNameOf(raw, redact) {
    const masked = typeof raw === 'string' ? redact(raw) : '';
    const last = masked.split(/[\\/]/).pop() ?? '';
    const clean = last.replace(/[^A-Za-z0-9._ -]/g, '_').replace(/^[. _]+/, '').trim().slice(0, NAME_MAX);
    return clean === '' ? 'file' : clean;
}
/** The kind a file goes as, or the code of why it cannot. */
function kindOf(file, wanted) {
    const size = file.bytes.length;
    const mime = mimeOf(file.mime);
    const photoFits = PHOTO_TYPES.includes(mime) && size <= exports.MAX_PHOTO_BYTES;
    if (wanted === undefined || wanted === 'auto')
        return photoFits ? 'photo' : 'document';
    if (wanted === 'photo')
        return !PHOTO_TYPES.includes(mime) ? 'BAD_PHOTO_TYPE' : photoFits ? 'photo' : 'FILE_TOO_LARGE';
    if (wanted === 'voice')
        return VOICE_TYPES.includes(mime) ? 'voice' : 'BAD_VOICE_TYPE';
    return 'document';
}
function textPart(boundary, name, value) {
    return Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`, 'utf8');
}
/** The multipart body with a boundary found in none of the parts (a random one, redrawn on the unlikely hit). */
function multipart(fields, field, file, name) {
    const content = Buffer.from(file.bytes.buffer, file.bytes.byteOffset, file.bytes.byteLength);
    for (let attempt = 0; attempt < 3; attempt += 1) {
        const boundary = `vcc${(0, node_crypto_1.randomBytes)(18).toString('hex')}`;
        if (content.includes(boundary) || fields.some(([, value]) => value.includes(boundary)))
            continue;
        const head = `--${boundary}\r\nContent-Disposition: form-data; name="${field}"; filename="${name}"\r\nContent-Type: ${mimeOf(file.mime)}\r\n\r\n`;
        const parts = [...fields.map(([key, value]) => textPart(boundary, key, value)), Buffer.from(head, 'utf8'), content, Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8')];
        return { boundary, bytes: Buffer.concat(parts) };
    }
    return null;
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
    const body = multipart(fieldsOf(chatId, fileKind, options, limits.redact), FIELDS[fileKind], file, fileNameOf(file.name, limits.redact));
    return body === null ? 'UPLOAD_FAILED' : { method: METHODS[fileKind], body };
}
