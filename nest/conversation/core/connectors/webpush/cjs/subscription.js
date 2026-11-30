"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_ADDRESS_CHARS = void 0;
Object.defineProperty(exports, "webPushAddress", { enumerable: true, get: function () { return webPushAddress; } });
Object.defineProperty(exports, "parseWebPushAddress", { enumerable: true, get: function () { return parseWebPushAddress; } });
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// The target of a delivery. `ChannelTarget.address` is a string, so a subscription travels as the JSON a browser gives
// (`PushSubscription.toJSON()`: `{ endpoint, keys: { p256dh, auth } }`; `expirationTime` is ignored). It is personal data (the endpoint
// is a capability to push to that browser): the connector never traces it, and no result or error repeats any part of it.
const base64url_js_1 = require("./base64url.js");
const ece_js_1 = require("./ece.js");
/** Longest address read (an endpoint of 2 048 characters and two short keys fit many times over). */
exports.MAX_ADDRESS_CHARS = 4096;
/** The `ChannelTarget.address` of a subscription (what the host stores and hands to the registry). */
function webPushAddress(subscription) {
    return JSON.stringify({ endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } });
}
/** The decoded keys of an address, or null for anything that is not `{ endpoint: string, keys: { p256dh, auth } }` with base64url keys of 65 and 16 bytes (RFC 8291 §3.2): checked here, before anything is signed or encrypted. */
function parseWebPushAddress(address) {
    if (typeof address !== 'string' || address.length > exports.MAX_ADDRESS_CHARS)
        return null;
    let parsed;
    try {
        parsed = JSON.parse(address);
    }
    catch {
        return null;
    }
    if (typeof parsed !== 'object' || parsed === null)
        return null;
    const { endpoint, keys } = parsed;
    if (typeof endpoint !== 'string' || typeof keys !== 'object' || keys === null)
        return null;
    const p256dh = (0, base64url_js_1.decodeBase64url)(keys.p256dh);
    const auth = (0, base64url_js_1.decodeBase64url)(keys.auth);
    return p256dh?.length === ece_js_1.PUBLIC_KEY_BYTES && auth?.length === ece_js_1.AUTH_BYTES ? { endpoint, p256dh, auth } : null;
}
