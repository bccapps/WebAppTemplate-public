"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.VapidError = exports.VAPID_TOKEN_SECONDS = void 0;
Object.defineProperty(exports, "decodeVapidPublicKey", { enumerable: true, get: function () { return decodeVapidPublicKey; } });
Object.defineProperty(exports, "vapidJwt", { enumerable: true, get: function () { return vapidJwt; } });
Object.defineProperty(exports, "vapidAuthorization", { enumerable: true, get: function () { return vapidAuthorization; } });
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// RFC 8292 (VAPID): the application server identifies itself to the push service with an ES256 JWT (`aud` = the push service origin,
// `exp` within 24 hours, `sub` = a contact) in `Authorization: vapid t=<jwt>, k=<public key>`. The private key arrives as a
// `SecretRef` and is revealed at the one point where the signature is made: it is never kept, logged or put in an error.
const node_crypto_1 = require("node:crypto");
const index_js_1 = require("../../core/cjs/index.js");
const base64url_js_1 = require("./base64url.js");
/** Lifetime of a token (RFC 8292 §2: at most 24 hours from the request; half of it leaves room for a skewed clock). */
exports.VAPID_TOKEN_SECONDS = 12 * 3600;
const PUBLIC_KEY_BYTES = 65;
const PRIVATE_KEY_BYTES = 32;
/** Thrown for a refusal; the message is the code. */
class VapidError extends Error {
    code;
    constructor(code) {
        super(code);
        this.name = 'VapidError';
        this.code = code;
    }
}
Object.defineProperty(exports, "VapidError", { enumerable: true, get: function () { return VapidError; } });
/** The public point of a pair, validated (65 bytes, uncompressed); null when it is not one. Shared by the constructor check and the signature. */
function decodeVapidPublicKey(publicKey) {
    const bytes = (0, base64url_js_1.decodeBase64url)(publicKey);
    return bytes !== null && bytes.length === PUBLIC_KEY_BYTES && bytes[0] === 0x04 ? bytes : null;
}
const segment = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
/** The private key object, after checking that the scalar really is the private half of `publicBytes` (a pair that does not match would be refused by every push service). */
function signingKey(keys, publicBytes) {
    const revealed = (0, index_js_1.revealSecret)(keys.privateKey);
    if (revealed === undefined)
        throw new VapidError('VAPID_KEY_MISSING');
    const decoded = (0, base64url_js_1.decodeBase64url)(revealed);
    // `web-push` (older versions) and Node's `ECDH.getPrivateKey()` drop a leading zero byte: one scalar in 256 is stored on 31 bytes.
    if (decoded === null || decoded.length === 0 || decoded.length > PRIVATE_KEY_BYTES)
        throw new VapidError('VAPID_KEY_INVALID');
    const scalar = Buffer.concat([Buffer.alloc(PRIVATE_KEY_BYTES - decoded.length), decoded]);
    const derived = (0, node_crypto_1.createECDH)('prime256v1');
    try {
        derived.setPrivateKey(scalar);
    }
    catch {
        throw new VapidError('VAPID_KEY_INVALID');
    }
    if (!derived.getPublicKey().equals(publicBytes))
        throw new VapidError('VAPID_KEY_MISMATCH');
    const jwk = { kty: 'EC', crv: 'P-256', d: (0, base64url_js_1.encodeBase64url)(scalar), x: (0, base64url_js_1.encodeBase64url)(publicBytes.subarray(1, 33)), y: (0, base64url_js_1.encodeBase64url)(publicBytes.subarray(33)) };
    return (0, node_crypto_1.createPrivateKey)({ key: jwk, format: 'jwk' });
}
/** The ES256 JWT: header `{typ, alg}`, claims `{aud, exp, sub}` (the order of the RFC 8292 §2.4 example), signature r ‖ s (JWS, not DER). */
function vapidJwt(keys, claims) {
    const publicBytes = decodeVapidPublicKey(keys.publicKey);
    if (publicBytes === null)
        throw new VapidError('VAPID_KEY_INVALID');
    const key = signingKey(keys, publicBytes);
    const signingInput = `${segment({ typ: 'JWT', alg: 'ES256' })}.${segment({ aud: claims.audience, exp: claims.nowSeconds + exports.VAPID_TOKEN_SECONDS, sub: claims.subject })}`;
    const signature = (0, node_crypto_1.sign)('sha256', Buffer.from(signingInput), { key, dsaEncoding: 'ieee-p1363' });
    return `${signingInput}.${signature.toString('base64url')}`;
}
/** `vapid t=<jwt>, k=<public key>`: the `Authorization` value for an `aes128gcm` push (RFC 8292 §3). */
function vapidAuthorization(keys, claims) {
    const publicBytes = decodeVapidPublicKey(keys.publicKey);
    if (publicBytes === null)
        throw new VapidError('VAPID_KEY_INVALID');
    return `vapid t=${vapidJwt(keys, claims)}, k=${(0, base64url_js_1.encodeBase64url)(publicBytes)}`;
}
