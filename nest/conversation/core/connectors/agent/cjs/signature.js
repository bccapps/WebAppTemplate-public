"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_PEER_KEYS = exports.MAX_REPLAY_WINDOW_MS = exports.DEFAULT_REPLAY_WINDOW_MS = exports.HEADER_IDEMPOTENCY = exports.HEADER_SIGNATURE = exports.HEADER_TIMESTAMP = exports.HEADER_PEER = exports.SIGNATURE_DOMAIN = exports.SIGNATURE_SCHEME = void 0;
Object.defineProperty(exports, "isPublicKeyHex", { enumerable: true, get: function () { return isPublicKeyHex; } });
Object.defineProperty(exports, "publicKeyHexFromSpki", { enumerable: true, get: function () { return publicKeyHexFromSpki; } });
Object.defineProperty(exports, "publicKeyHexOf", { enumerable: true, get: function () { return publicKeyHexOf; } });
Object.defineProperty(exports, "generateAgentKeyPair", { enumerable: true, get: function () { return generateAgentKeyPair; } });
Object.defineProperty(exports, "signingKeyFromPkcs8", { enumerable: true, get: function () { return signingKeyFromPkcs8; } });
Object.defineProperty(exports, "signedMessage", { enumerable: true, get: function () { return signedMessage; } });
Object.defineProperty(exports, "signAgentRequest", { enumerable: true, get: function () { return signAgentRequest; } });
Object.defineProperty(exports, "verifyAgentSignature", { enumerable: true, get: function () { return verifyAgentSignature; } });
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// The signature scheme between two agents' hosts (docs/connectors.md N9): Ed25519 over a domain-separated message that
// names the sender, the audience (`agent:<receiver instance>`), the timestamp and the exact body bytes. Each peer has its
// OWN key pair: the receiver holds only public keys (nothing to steal that could forge a peer), a peer's key signs for that
// peer alone (the sender id is in the signed message and the body's own `peer` is checked against it). Nothing here logs
// or returns key material.
const node_crypto_1 = require("node:crypto");
const index_js_1 = require("../../core/cjs/index.js");
exports.SIGNATURE_SCHEME = 'ed25519';
/** Domain separation: a signature made for this scheme is useless for any other use of the same key. */
exports.SIGNATURE_DOMAIN = 'vcc.agent.v1';
exports.HEADER_PEER = 'x-vcc-agent-peer';
exports.HEADER_TIMESTAMP = 'x-vcc-agent-timestamp';
exports.HEADER_SIGNATURE = 'x-vcc-agent-signature';
exports.HEADER_IDEMPOTENCY = 'idempotency-key';
/** How far a signed timestamp may be from the receiver's clock (default 5 minutes, at most 15). */
exports.DEFAULT_REPLAY_WINDOW_MS = 300_000;
exports.MAX_REPLAY_WINDOW_MS = 900_000;
/** Public keys one peer may hold at once (a rotation overlaps two; more is a configuration mistake). */
exports.MAX_PEER_KEYS = 4;
const KEY_HEX = /^[0-9a-f]{64}$/i;
const SIGNATURE_SHAPE = /^ed25519=[0-9a-f]{128}$/i;
const TIMESTAMP_SHAPE = /^\d{1,12}$/;
const SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');
/** A key nobody holds the private half of: it pads every check to `MAX_PEER_KEYS` verifications (constant work, known peer or not). */
const DECOY_KEY = generateAgentKeyPair().publicKeyHex;
/** True for a raw Ed25519 public key in hex (32 bytes), the form `PeerEntry.publicKeys` holds. */
function isPublicKeyHex(value) {
    return typeof value === 'string' && KEY_HEX.test(value);
}
/** The raw public key (hex) of a base64 SPKI DER key, the form AgentHub federation stores (`signPublicKey`). Throws when it is not Ed25519. */
function publicKeyHexFromSpki(spkiBase64) {
    const der = Buffer.from(spkiBase64, 'base64');
    if (der.length !== SPKI_PREFIX.length + 32 || !der.subarray(0, SPKI_PREFIX.length).equals(SPKI_PREFIX))
        throw new Error('not an Ed25519 SPKI public key');
    return der.subarray(SPKI_PREFIX.length).toString('hex');
}
/** The raw public key (hex) of an Ed25519 key object (private or public). Throws on another curve. */
function publicKeyHexOf(key) {
    const publicKey = key.type === 'private' ? (0, node_crypto_1.createPublicKey)(key) : key;
    if (publicKey.asymmetricKeyType !== 'ed25519')
        throw new Error('not an Ed25519 key');
    return publicKeyHexFromSpki(publicKey.export({ type: 'spki', format: 'der' }).toString('base64'));
}
/** A new signing key pair: `privateKey` stays in the host's vault, `publicKeyHex` goes to the peers' directories. */
function generateAgentKeyPair() {
    const { privateKey } = (0, node_crypto_1.generateKeyPairSync)('ed25519');
    return { privateKey, publicKeyHex: publicKeyHexOf(privateKey) };
}
/** An Ed25519 private key from its base64 PKCS#8 DER form (what AgentHub stores encrypted). Throws on anything else. */
function signingKeyFromPkcs8(pkcs8Base64) {
    const key = (0, node_crypto_1.createPrivateKey)({ key: Buffer.from(pkcs8Base64, 'base64'), type: 'pkcs8', format: 'der' });
    if (key.asymmetricKeyType !== 'ed25519')
        throw new Error('not an Ed25519 key');
    return key;
}
/** The exact bytes signed: domain, sender, audience, timestamp (seconds), then the body as received. */
function signedMessage(senderId, audience, timestamp, body) {
    return Buffer.concat([Buffer.from(`${exports.SIGNATURE_DOMAIN}\n${senderId}\n${audience}\n${timestamp}\n`, 'utf8'), body]);
}
/** The timestamp and signature headers of a call from `senderId` to `audience` (`agent:<receiver instance>`). */
function signAgentRequest(key, senderId, audience, timestampSeconds, body) {
    const timestamp = String(timestampSeconds);
    const bytes = typeof body === 'string' ? Buffer.from(body, 'utf8') : body;
    const signature = (0, node_crypto_1.sign)(null, signedMessage(senderId, audience, timestamp, bytes), key).toString('hex');
    return { timestamp, signature: `${exports.SIGNATURE_SCHEME}=${signature}` };
}
/**
 * Receiver-side check, also what a third party's receiver copies. The signature is judged first (any listed key; always
 * `MAX_PEER_KEYS` verifications, the missing ones against a decoy key, so the work does not tell how many keys a peer has), so
 * `STALE_TIMESTAMP` is only ever said of an authentic call; a malformed header is `BAD_SIGNATURE`, an absent one
 * `MISSING_SIGNATURE`. Throws `RangeError` on a window that is not a positive number of ms within the maximum (fail closed).
 */
function verifyAgentSignature(check) {
    const { windowMs, timestamp, signature } = check;
    if (!Number.isFinite(windowMs) || windowMs <= 0 || windowMs > exports.MAX_REPLAY_WINDOW_MS)
        throw new RangeError('windowMs must be 1 to 900000');
    if (signature === undefined || signature.trim() === '' || timestamp === undefined)
        return { ok: false, code: 'MISSING_SIGNATURE' };
    if (!TIMESTAMP_SHAPE.test(timestamp) || !SIGNATURE_SHAPE.test(signature))
        return { ok: false, code: 'BAD_SIGNATURE' };
    const message = signedMessage(check.senderId, check.audience, timestamp, check.body);
    const hex = signature.slice(exports.SIGNATURE_SCHEME.length + 1);
    const keys = check.publicKeys.slice(0, exports.MAX_PEER_KEYS);
    while (keys.length < exports.MAX_PEER_KEYS)
        keys.push(DECOY_KEY);
    const valid = keys.map((key) => (0, index_js_1.verifyEd25519)(key, message, hex)).some(Boolean);
    if (!valid)
        return { ok: false, code: 'BAD_SIGNATURE' };
    return (0, index_js_1.withinReplayWindow)(timestamp, check.nowMs, windowMs) ? { ok: true } : { ok: false, code: 'STALE_TIMESTAMP' };
}
