"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.EncryptionError = exports.MAX_PLAINTEXT_BYTES = exports.HEADER_BYTES = exports.AUTH_BYTES = exports.PUBLIC_KEY_BYTES = exports.MAX_BODY_BYTES = exports.RECORD_SIZE = void 0;
Object.defineProperty(exports, "deriveContentKeys", { enumerable: true, get: function () { return deriveContentKeys; } });
Object.defineProperty(exports, "encryptWithEntropy", { enumerable: true, get: function () { return encryptWithEntropy; } });
Object.defineProperty(exports, "encryptWebPush", { enumerable: true, get: function () { return encryptWebPush; } });
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// RFC 8291 (Web Push message encryption) over RFC 8188 (`aes128gcm`), on `node:crypto` alone: ECDH P-256, HKDF-SHA256,
// AES-128-GCM. One record per message (the push service guarantees only 4096 bytes of body, RFC 8030 §7.2), so the body is
//   salt (16) | record size (4, big endian) | key id length (1) = 65 | key id = the sender's ephemeral public key (65) | ciphertext | tag (16)
// with a plaintext of `data | 0x02 | zeros` (0x02 = the last-record delimiter, the zeros are the padding that hides the length).
const node_crypto_1 = require("node:crypto");
/** The record size written in the header (RFC 8291 §4: at least 18; 4096 is what browsers and `web-push` use). */
exports.RECORD_SIZE = 4096;
/** The whole body a push service must accept (RFC 8030 §7.2 / RFC 8291 §4): the wire bound of this connector. */
exports.MAX_BODY_BYTES = 4096;
const SALT_BYTES = 16;
/** An uncompressed P-256 point, and the receiver's auth secret. */
exports.PUBLIC_KEY_BYTES = 65;
exports.AUTH_BYTES = 16;
const TAG_BYTES = 16;
/** Salt, record size, key id length, key id. */
exports.HEADER_BYTES = SALT_BYTES + 4 + 1 + exports.PUBLIC_KEY_BYTES;
/** 4096 - 86 (header) - 16 (tag) - 1 (delimiter) = 3993: the largest plaintext (RFC 8291 §4). */
exports.MAX_PLAINTEXT_BYTES = exports.MAX_BODY_BYTES - exports.HEADER_BYTES - TAG_BYTES - 1;
const DELIMITER = 0x02;
/** Thrown for a refusal; the message is the code (never a key). */
class EncryptionError extends Error {
    code;
    constructor(code) {
        super(code);
        this.name = 'EncryptionError';
        this.code = code;
    }
}
Object.defineProperty(exports, "EncryptionError", { enumerable: true, get: function () { return EncryptionError; } });
const ascii = (text) => Buffer.from(`${text}\0`, 'latin1');
/** RFC 8291 §3.4 and RFC 8188 §2.2-2.3: PRK_key = HKDF-Extract(auth, ecdh), IKM = Expand("WebPush: info\0" ‖ ua ‖ as, 32), then the CEK and the nonce from the salt. */
function deriveContentKeys(input) {
    const { ecdhSecret, keys, asPublic, salt } = input;
    const keyInfo = Buffer.concat([ascii('WebPush: info'), keys.p256dh, asPublic]);
    const ikm = Buffer.from((0, node_crypto_1.hkdfSync)('sha256', ecdhSecret, keys.auth, keyInfo, 32));
    const cek = Buffer.from((0, node_crypto_1.hkdfSync)('sha256', ikm, salt, ascii('Content-Encoding: aes128gcm'), 16));
    const nonce = Buffer.from((0, node_crypto_1.hkdfSync)('sha256', ikm, salt, ascii('Content-Encoding: nonce'), 12));
    return { cek, nonce };
}
/** The plaintext of the record: the data, the delimiter, zeros up to the next multiple of `padBlock` (never beyond the largest record). */
function paddedRecord(data, padBlock) {
    const used = data.length + 1;
    const target = Math.min(Math.ceil(used / padBlock) * padBlock, exports.MAX_PLAINTEXT_BYTES + 1);
    const record = Buffer.alloc(Math.max(used, target));
    record.set(data, 0);
    record[data.length] = DELIMITER;
    return record;
}
function checkKeys(keys) {
    if (keys.p256dh.length !== exports.PUBLIC_KEY_BYTES || keys.p256dh[0] !== 0x04 || keys.auth.length !== exports.AUTH_BYTES)
        throw new EncryptionError('SUBSCRIPTION_INVALID');
}
/** The ECDH secret with the browser's key; a point that is not on P-256 is refused by OpenSSL (RFC 8291 §7: the receiver's key MUST be validated). */
function sharedSecret(ephemeral, uaPublic) {
    try {
        return ephemeral.computeSecret(uaPublic);
    }
    catch {
        throw new EncryptionError('SUBSCRIPTION_INVALID');
    }
}
/**
 * The deterministic core: encrypts `data` for `keys` with the GIVEN ephemeral key pair and salt. Only the RFC 8291 §5 test vector and
 * the specs call it directly (a fresh pair and salt are what makes each message safe); `encryptWebPush` is the public door.
 */
function encryptWithEntropy(data, keys, entropy, padBlock = 1) {
    checkKeys(keys);
    if (data.length > exports.MAX_PLAINTEXT_BYTES)
        throw new EncryptionError('PAYLOAD_TOO_LARGE');
    if (entropy.salt.length !== SALT_BYTES)
        throw new Error('encryptWithEntropy: the salt is 16 bytes');
    const asPublic = entropy.ephemeral.getPublicKey();
    const { cek, nonce } = deriveContentKeys({ ecdhSecret: sharedSecret(entropy.ephemeral, keys.p256dh), keys, asPublic, salt: entropy.salt });
    const cipher = (0, node_crypto_1.createCipheriv)('aes-128-gcm', cek, nonce, { authTagLength: TAG_BYTES });
    const sealed = Buffer.concat([cipher.update(paddedRecord(data, padBlock)), cipher.final(), cipher.getAuthTag()]);
    const header = Buffer.alloc(SALT_BYTES + 5);
    header.set(entropy.salt, 0);
    header.writeUInt32BE(exports.RECORD_SIZE, SALT_BYTES);
    header[SALT_BYTES + 4] = exports.PUBLIC_KEY_BYTES;
    return Buffer.concat([header, asPublic, sealed]);
}
/**
 * The body of a Web Push request for `data` (at most `MAX_PLAINTEXT_BYTES`, else `PAYLOAD_TOO_LARGE`): a fresh ephemeral P-256 key
 * and a fresh random salt every call. The result is at most `MAX_BODY_BYTES`. `padBlock` rounds the plaintext up to a multiple of it
 * (1 = no padding). A subscription key that is not a P-256 point is `SUBSCRIPTION_INVALID`.
 */
function encryptWebPush(data, keys, padBlock = 1) {
    const ephemeral = (0, node_crypto_1.createECDH)('prime256v1');
    ephemeral.generateKeys();
    return encryptWithEntropy(data, keys, { ephemeral, salt: (0, node_crypto_1.randomBytes)(SALT_BYTES) }, padBlock);
}
