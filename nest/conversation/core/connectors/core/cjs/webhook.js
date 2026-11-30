"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
Object.defineProperty(exports, "brandVerified", { enumerable: true, get: function () { return brandVerified; } });
Object.defineProperty(exports, "isVerified", { enumerable: true, get: function () { return isVerified; } });
Object.defineProperty(exports, "decodeJsonBody", { enumerable: true, get: function () { return decodeJsonBody; } });
Object.defineProperty(exports, "headerOf", { enumerable: true, get: function () { return headerOf; } });
Object.defineProperty(exports, "constantTimeEqual", { enumerable: true, get: function () { return constantTimeEqual; } });
Object.defineProperty(exports, "hmacSignature", { enumerable: true, get: function () { return hmacSignature; } });
Object.defineProperty(exports, "verifyHmacSignature", { enumerable: true, get: function () { return verifyHmacSignature; } });
Object.defineProperty(exports, "verifyEd25519", { enumerable: true, get: function () { return verifyEd25519; } });
Object.defineProperty(exports, "withinReplayWindow", { enumerable: true, get: function () { return withinReplayWindow; } });
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// Webhook verification (RB3 a): a connector's `verifyWebhook` sees the raw bytes and the headers, nothing parsed, and
// answers with constant-time comparisons. Only after its verdict does `ingestWebhook` parse the body and build the
// `VerifiedUpdate` that `parseUpdate` requires. The brand is a module-private `WeakSet` of the objects this package built
// (a symbol on the object would be copied or re-created by any code that reads it): `isVerified` is true only for an
// object `brandVerified` returned, never for a copy, a spread or a look-alike. A connector calls `isVerified` FIRST in
// `parseUpdate` (docs/connectors.md §7, rule of every N lot) and the testing module has the conformance check for it.
const node_crypto_1 = require("node:crypto");
/** Makes `VerifiedUpdate` nominal for the compiler only; the run-time proof is `isVerified`. */
const VERIFIED = Symbol('vcc.connectors.verified');
const BUILT = new WeakSet();
/** Brands a parsed body (package-internal: `ingest.ts`, `testing.ts`; not exported by `index.ts`). */
function brandVerified(body, via, source) {
    const update = Object.freeze({ [VERIFIED]: true, via, body, ...(source === undefined ? {} : { source }) });
    BUILT.add(update);
    return update;
}
/** True only for an object `brandVerified` built (so `ingestWebhook` / `ingestPolled` after their checks): the first line of every `parseUpdate`. */
function isVerified(update) {
    return typeof update === 'object' && update !== null && BUILT.has(update);
}
/** The default reading of a verified webhook body: UTF-8 (strict), then JSON. Throws when it is neither (`Connector.decodeBody` implementations call it for the routes that are plain JSON). */
function decodeJsonBody(rawBody) {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(rawBody));
}
/** The value of a header (names are compared lower-cased). */
function headerOf(request, name) {
    return request.headers[name.toLowerCase()];
}
const COMPARE_KEY = (0, node_crypto_1.randomBytes)(32);
/**
 * Two strings compared in constant time, length included: both are first reduced to an HMAC under a per-process
 * random key, so the comparison always runs over 32 bytes and a length difference is not answered early.
 */
function constantTimeEqual(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string')
        return false;
    const left = (0, node_crypto_1.createHmac)('sha256', COMPARE_KEY).update(a, 'utf8').digest();
    const right = (0, node_crypto_1.createHmac)('sha256', COMPARE_KEY).update(b, 'utf8').digest();
    return (0, node_crypto_1.timingSafeEqual)(left, right);
}
/** The HMAC of `message`, encoded, with its prefix: the expected signature. */
function hmacSignature(check) {
    const digest = (0, node_crypto_1.createHmac)(check.algorithm ?? 'sha256', check.secret).update(check.message).digest(check.encoding ?? 'hex');
    return `${check.prefix ?? ''}${digest}`;
}
/** True when the received signature is the expected one (constant time). */
function verifyHmacSignature(check) {
    if (check.signature === undefined || check.signature === '')
        return false;
    return constantTimeEqual(check.signature, hmacSignature(check));
}
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');
/** An Ed25519 signature (Discord interactions): `publicKey` 32 raw bytes in hex, `signature` 64 bytes in hex. */
function verifyEd25519(publicKeyHex, message, signatureHex) {
    if (signatureHex === undefined || !/^[0-9a-f]{128}$/i.test(signatureHex) || !/^[0-9a-f]{64}$/i.test(publicKeyHex))
        return false;
    try {
        const key = (0, node_crypto_1.createPublicKey)({ key: Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(publicKeyHex, 'hex')]), format: 'der', type: 'spki' });
        const data = typeof message === 'string' ? Buffer.from(message, 'utf8') : message;
        return (0, node_crypto_1.verify)(null, data, key, Buffer.from(signatureHex, 'hex'));
    }
    catch {
        return false;
    }
}
/** A signed timestamp (seconds) within `windowMs` of now (Slack: 5 minutes): replay protection. */
function withinReplayWindow(timestampSeconds, nowMs, windowMs = 300_000) {
    if (timestampSeconds === undefined || !/^\d{1,12}$/.test(timestampSeconds))
        return false;
    return Math.abs(nowMs - Number(timestampSeconds) * 1000) <= windowMs;
}
