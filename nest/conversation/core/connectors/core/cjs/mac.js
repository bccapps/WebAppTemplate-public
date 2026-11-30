"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.hkdfLabelButtonMac = exports.HKDF_LABEL_REFS = exports.HKDF_LABEL_HANDLES = exports.HmacMac = exports.MIN_MAC_CHARS = void 0;
Object.defineProperty(exports, "hmacBase64url", { enumerable: true, get: function () { return hmacBase64url; } });
Object.defineProperty(exports, "deriveKey", { enumerable: true, get: function () { return deriveKey; } });
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// The `Mac` port (contract §3.9: `MacSignRequest` / `MacVerifyRequest` are reserved to the host side, the core never
// signs): sign a payload with the host's current key, verify it with the key it names. Keys never leave the host; the
// default implementation is HMAC-SHA256 over a keyring (rotation: the first key signs, every listed key verifies).
const node_crypto_1 = require("node:crypto");
const webhook_js_1 = require("./webhook.js");
/** 16 base64url characters = 96 bits: the shortest MAC `verify` accepts. */
exports.MIN_MAC_CHARS = 16;
const KEY_ID = /^[0-9a-z]$/;
const MIN_SECRET_BYTES = 32;
/** HMAC-SHA256 over a keyring. Throws at construction on a bad keyring (a setup error, never at run time). */
class HmacMac {
    #keys;
    #current;
    constructor(keys) {
        const [current] = keys;
        if (current === undefined)
            throw new Error('HmacMac: the keyring is empty');
        for (const key of keys) {
            if (!KEY_ID.test(key.id))
                throw new Error('HmacMac: a key id is one character [0-9a-z]');
            if (key.secret.length < MIN_SECRET_BYTES)
                throw new Error('HmacMac: a key is 32 bytes or more');
        }
        if (new Set(keys.map((key) => key.id)).size !== keys.length)
            throw new Error('HmacMac: duplicate key id');
        this.#keys = new Map(keys.map((key) => [key.id, key.secret]));
        this.#current = current;
    }
    sign(payload) {
        return { keyId: this.#current.id, mac: hmacBase64url(this.#current.secret, payload) };
    }
    verify(payload, signature) {
        const secret = this.#keys.get(signature.keyId);
        if (secret === undefined || signature.mac.length < exports.MIN_MAC_CHARS)
            return false;
        const expected = hmacBase64url(secret, payload).slice(0, signature.mac.length);
        return (0, webhook_js_1.constantTimeEqual)(signature.mac, expected);
    }
}
Object.defineProperty(exports, "HmacMac", { enumerable: true, get: function () { return HmacMac; } });
/** HMAC-SHA256 of a UTF-8 payload, base64url (43 characters). */
function hmacBase64url(secret, payload) {
    return (0, node_crypto_1.createHmac)('sha256', secret).update(payload, 'utf8').digest('base64url');
}
/** The fixed HKDF labels of the three purpose keys (docs/connectors.md §4): the same strings in the host, the docs and the examples. */
exports.HKDF_LABEL_HANDLES = 'handles';
exports.HKDF_LABEL_REFS = 'refs';
/** The label of the button MAC key whose keyring id is `keyId` (`buttons.a`). */
const hkdfLabelButtonMac = (keyId) => `buttons.${keyId}`;
Object.defineProperty(exports, "hkdfLabelButtonMac", { enumerable: true, get: function () { return hkdfLabelButtonMac; } });
/**
 * A purpose key derived from one host master secret (HKDF-SHA256, `label` as info): the button MAC keys, the card
 * handle key and the channel-ref key are distinct keys, so one never verifies for another.
 */
function deriveKey(master, label, bytes = 32) {
    if (master.length < MIN_SECRET_BYTES)
        throw new Error('deriveKey: the master secret is 32 bytes or more');
    return new Uint8Array((0, node_crypto_1.hkdfSync)('sha256', master, new Uint8Array(0), `vcc.connectors.${label}`, bytes));
}
