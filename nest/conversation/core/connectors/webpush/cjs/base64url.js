"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
Object.defineProperty(exports, "decodeBase64url", { enumerable: true, get: function () { return decodeBase64url; } });
Object.defineProperty(exports, "encodeBase64url", { enumerable: true, get: function () { return encodeBase64url; } });
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// base64url as the Web Push specs use it (RFC 4648 §5, no padding on the wire). Decoding is STRICT: `Buffer.from(x, 'base64url')`
// silently skips illegal characters, which would let a mangled key or auth secret through as a different, shorter one.
const ALPHABET = /^[A-Za-z0-9_-]*$/;
/** The bytes of a base64url string (a trailing `=` or `==` is tolerated, as some stores keep it), or null when it is not canonical base64url. */
function decodeBase64url(value) {
    if (typeof value !== 'string' || value.length > 4096)
        return null;
    const bare = value.replace(/={1,2}$/, '');
    if (!ALPHABET.test(bare) || bare.length % 4 === 1)
        return null;
    const bytes = Buffer.from(bare, 'base64url');
    return bytes.toString('base64url') === bare ? bytes : null;
}
function encodeBase64url(bytes) {
    return Buffer.from(bytes).toString('base64url');
}
