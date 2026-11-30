"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MIN_SECRET_CHARS = exports.WEBHOOK_SECRET_PREFIX = exports.HEADER_IDEMPOTENCY = exports.HEADER_SIGNATURE = exports.HEADER_TIMESTAMP = exports.SIGNATURE_VERSION = void 0;
Object.defineProperty(exports, "generateWebhookSecret", { enumerable: true, get: function () { return generateWebhookSecret; } });
Object.defineProperty(exports, "signWebhook", { enumerable: true, get: function () { return signWebhook; } });
Object.defineProperty(exports, "verifyWebhookSignature", { enumerable: true, get: function () { return verifyWebhookSignature; } });
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// The signature scheme of the outbound webhook (Stripe / Slack style), shared by the sender and by the receiver-side
// helper a third party copies or imports. The signed message is `<timestamp>.<body>`: `timestamp` is Unix SECONDS as
// sent in `X-VCC-Timestamp`, `body` the exact request bytes. The signature header holds one `v1=<hex HMAC-SHA256>` per
// secret in force (several during a rotation, comma separated); a receiver accepts the call when ANY entry matches one
// of its secrets AND the timestamp is within its tolerance (replay protection). The secret is the whole string,
// prefix included, as UTF-8 bytes. Nothing here logs or returns a secret.
const node_crypto_1 = require("node:crypto");
const index_js_1 = require("../../core/cjs/index.js");
exports.SIGNATURE_VERSION = 'v1';
exports.HEADER_TIMESTAMP = 'x-vcc-timestamp';
exports.HEADER_SIGNATURE = 'x-vcc-signature';
exports.HEADER_IDEMPOTENCY = 'idempotency-key';
/** Same format as AgentHub's notification webhook secrets (`whsec_` + 43 base64url characters): already masked and scanned. */
exports.WEBHOOK_SECRET_PREFIX = 'whsec_';
/** A secret shorter than this is refused at signing time (`SECRET_WEAK`): a generated one has 49 characters. */
exports.MIN_SECRET_CHARS = 32;
/** More signature entries than this in a header are ignored (bounds a receiver's work). */
const MAX_SIGNATURE_ENTRIES = 8;
/** A new signing secret: `prefix` + 32 random bytes in base64url. Shown to its owner ONCE; the host stores it as a secret. */
function generateWebhookSecret(prefix = exports.WEBHOOK_SECRET_PREFIX) {
    return `${prefix}${(0, node_crypto_1.randomBytes)(32).toString('base64url')}`;
}
function messageOf(timestamp, body) {
    const bytes = typeof body === 'string' ? Buffer.from(body, 'utf8') : body;
    return Buffer.concat([Buffer.from(`${timestamp}.`, 'utf8'), bytes]);
}
function entryOf(secret, timestamp, body) {
    return (0, index_js_1.hmacSignature)({ secret, message: messageOf(timestamp, body), prefix: `${exports.SIGNATURE_VERSION}=` });
}
/** The two headers of a signed call, for the secrets in force (the first is the current one). */
function signWebhook(secrets, timestampSeconds, body) {
    const timestamp = String(timestampSeconds);
    return { timestamp, signature: secrets.map((secret) => entryOf(secret, timestamp, body)).join(',') };
}
function candidatesOf(signature) {
    return signature.split(',').map((entry) => entry.trim()).filter((entry) => entry.startsWith(`${exports.SIGNATURE_VERSION}=`)).slice(0, MAX_SIGNATURE_ENTRIES);
}
/** True when any received entry equals the expected one of any secret; every pair is compared (no early exit). */
function anyMatch(secrets, timestamp, body, received) {
    let matched = false;
    for (const secret of secrets) {
        if (secret === '')
            continue;
        const expected = entryOf(secret, timestamp, body);
        for (const entry of received)
            matched = (0, index_js_1.constantTimeEqual)(entry, expected) || matched;
    }
    return matched;
}
/**
 * Receiver-side check of a call: `timestamp` and `signature` are the values of `X-VCC-Timestamp` and `X-VCC-Signature`,
 * `body` the EXACT bytes received (before any JSON parsing), `secret` the receiver's secret (an array while it rotates),
 * `toleranceMs` how far the timestamp may be from `now` (ms; 5 minutes is usual), `now` the receiver's clock (ms).
 * Constant time on the signature. The signature is judged first, so `STALE_TIMESTAMP` is only ever said of an authentic
 * call. Throws `RangeError` on a tolerance that is not a positive number (a setup mistake: fail closed, never open).
 */
function verifyWebhookSignature(secret, timestamp, body, signature, toleranceMs, now) {
    if (!Number.isFinite(toleranceMs) || toleranceMs <= 0)
        throw new RangeError('toleranceMs must be a positive number of milliseconds');
    if (signature === undefined || signature.trim() === '' || timestamp === undefined)
        return { ok: false, code: 'MISSING_SIGNATURE' };
    if (!/^\d{1,12}$/.test(timestamp))
        return { ok: false, code: 'BAD_TIMESTAMP' };
    const secrets = typeof secret === 'string' ? [secret] : secret;
    if (!anyMatch(secrets, timestamp, body, candidatesOf(signature)))
        return { ok: false, code: 'BAD_SIGNATURE' };
    return Math.abs(now - Number(timestamp) * 1000) <= toleranceMs ? { ok: true } : { ok: false, code: 'STALE_TIMESTAMP' };
}
