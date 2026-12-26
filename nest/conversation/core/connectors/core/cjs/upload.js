"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
Object.defineProperty(exports, "mimeOf", { enumerable: true, get: function () { return mimeOf; } });
Object.defineProperty(exports, "fileNameOf", { enumerable: true, get: function () { return fileNameOf; } });
Object.defineProperty(exports, "multipartBody", { enumerable: true, get: function () { return multipartBody; } });
Object.defineProperty(exports, "readPlanFiles", { enumerable: true, get: function () { return readPlanFiles; } });
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// Files a channel uploads (shared by the connectors that send a plan's attachments: Telegram, Discord): the host's door to the bytes
// (`FilePort`), a file name and a media type that cannot break a header, a multipart body built from bytes, and the reading of a plan's
// files (all of them, checked, BEFORE anything is sent). Nothing here calls the network or sees a token; every refusal is a fixed code.
const node_crypto_1 = require("node:crypto");
const delivery_js_1 = require("./delivery.js");
const NAME_MAX = 100;
const MIME = /^[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]{0,126}\/[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]{0,126}$/;
const FALLBACK_MIME = 'application/octet-stream';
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
function textPart(boundary, name, value) {
    return Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`, 'utf8');
}
function filePart(boundary, part, content) {
    const head = `--${boundary}\r\nContent-Disposition: form-data; name="${part.field}"; filename="${part.name}"\r\nContent-Type: ${mimeOf(part.file.mime)}\r\n\r\n`;
    return [Buffer.from(head, 'utf8'), content, Buffer.from('\r\n', 'utf8')];
}
/** The multipart body with a boundary found in none of the parts (a random one, redrawn on the unlikely hit); null when none was found. */
function multipartBody(fields, files) {
    const contents = files.map(({ file: { bytes } }) => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    for (let attempt = 0; attempt < 3; attempt += 1) {
        const boundary = `vcc${(0, node_crypto_1.randomBytes)(18).toString('hex')}`;
        if (contents.some((content) => content.includes(boundary)) || fields.some(([, value]) => value.includes(boundary)))
            continue;
        const parts = [
            ...fields.map(([key, value]) => textPart(boundary, key, value)),
            ...files.flatMap((part, at) => filePart(boundary, part, contents[at] ?? Buffer.alloc(0))),
            Buffer.from(`--${boundary}--\r\n`, 'utf8'),
        ];
        return { boundary, bytes: Buffer.concat(parts) };
    }
    return null;
}
async function readOne(port, attachment, cap) {
    let found;
    try {
        found = await port.read(attachment.ref, { maxBytes: Math.max(0, Math.min(attachment.size, cap)) });
    }
    catch {
        return (0, delivery_js_1.failedResult)('transient', 'FILE_READ_FAILED');
    }
    if (found === undefined)
        return (0, delivery_js_1.failedResult)('permanent', 'FILE_NOT_FOUND');
    const { bytes } = found;
    if (!(bytes instanceof Uint8Array))
        return (0, delivery_js_1.failedResult)('permanent', 'BAD_FILE');
    if (bytes.length > attachment.size)
        return (0, delivery_js_1.failedResult)('permanent', 'FILE_SIZE_MISMATCH');
    if (bytes.length > cap)
        return (0, delivery_js_1.failedResult)('permanent', 'FILE_TOO_LARGE');
    if (bytes.length === 0)
        return (0, delivery_js_1.failedResult)('permanent', 'FILE_EMPTY');
    return { bytes, name: attachment.name, mime: attachment.mime };
}
/**
 * Reads a plan's attachments through the port, ALL of them and BEFORE anything is sent: a port failure then fails the whole
 * plan with nothing sent, so a retry never sends the text twice. Each read is given `min(declared size, cap)`; a file that is
 * not bytes, is empty, is larger than the cap or larger than the plan declared (`FILE_SIZE_MISMATCH`: the port is the host's,
 * its answer is checked, not trusted) is refused here. Returns the files in order, or the failure.
 */
async function readPlanFiles(port, attachments, cap) {
    const files = [];
    for (const attachment of attachments) {
        const file = await readOne(port, attachment, cap);
        if (!('bytes' in file))
            return file;
        files.push(file);
    }
    return files;
}
