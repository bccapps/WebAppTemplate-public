"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.HmacLinkSigner = void 0;
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// Signed links (plan §6: no buttons on e-mail, each signed action becomes a link to the host app). A link is
//   <base URL>?x=<x1 payload>&s=<link MAC>
// `x1` is the framework's signed button payload (docs/connectors.md §4: handle, index, expiry, MAC of the button key) and
// stays the authority: `resolvePress` checks its MAC and expiry. `s` is a second MAC under a DEDICATED key (HKDF label
// `email.links`) over (base URL, payload): a link is bound to the one allow-listed base URL (a payload cut from a link
// of app A never verifies on app B), and it is a cheap pre-filter that needs no card lookup. The link carries the
// payload only: no address, no name, no text. The base URL is fixed configuration, never a value from a message.
const index_js_1 = require("../../core/cjs/index.js");
const X1 = /^x1:[0-9a-z]:[A-Za-z0-9_-]{12}:[0-9a-z]{1,2}:[0-9a-z]{1,7}:[A-Za-z0-9_-]{16}$/;
const SIGNATURE = /^[A-Za-z0-9_-]{22}$/;
const SIGNATURE_CHARS = 22;
const MAX_URL = 2048;
/** The base URL as it is compared (origin and path), or a thrown setup error. */
function checkedBase(baseUrl) {
    const verdict = (0, index_js_1.validateTargetUrl)(baseUrl, { admin: false, maxLength: 512 });
    if (!verdict.ok)
        throw new Error('HmacLinkSigner: the base URL is https, without credentials');
    const { url } = verdict;
    const labels = url.hostname.split('.');
    const dnsName = labels.length >= 2 && !(0, index_js_1.isLocalName)(url.hostname) && !/^\d+$/.test(labels[labels.length - 1] ?? '');
    if (!dnsName || baseUrl.includes('#') || url.search !== '')
        throw new Error('HmacLinkSigner: the base URL is a DNS name, without query or fragment');
    return `${url.origin}${url.pathname}`;
}
/** HMAC links over one allow-listed base URL. Throws at construction on a bad key or base URL (a setup error). */
class HmacLinkSigner {
    #key;
    #base;
    constructor(options) {
        if (options.key.length < 32)
            throw new Error('HmacLinkSigner: the key is 32 bytes or more');
        this.#key = options.key;
        this.#base = checkedBase(options.baseUrl);
    }
    #mac(data) {
        const framed = ['vcc.email.link.v1', this.#base, data].map((field) => `${field.length}:${field}`).join('|');
        return (0, index_js_1.hmacBase64url)(this.#key, framed).slice(0, SIGNATURE_CHARS);
    }
    linkFor(data) {
        return X1.test(data) ? `${this.#base}?x=${data}&s=${this.#mac(data)}` : null;
    }
    verify(url) {
        if (typeof url !== 'string' || url.length > MAX_URL)
            return { ok: false, code: 'LINK_MALFORMED' };
        let parsed;
        try {
            parsed = new URL(url);
        }
        catch {
            return { ok: false, code: 'LINK_MALFORMED' };
        }
        if (`${parsed.origin}${parsed.pathname}` !== this.#base)
            return { ok: false, code: 'LINK_BAD_BASE' };
        const params = [...parsed.searchParams.keys()].sort().join(',');
        const data = parsed.searchParams.get('x') ?? '';
        const signature = parsed.searchParams.get('s') ?? '';
        if (params !== 's,x' || !X1.test(data) || !SIGNATURE.test(signature))
            return { ok: false, code: 'LINK_MALFORMED' };
        return (0, index_js_1.constantTimeEqual)(signature, this.#mac(data)) ? { ok: true, data } : { ok: false, code: 'LINK_BAD_SIGNATURE' };
    }
}
Object.defineProperty(exports, "HmacLinkSigner", { enumerable: true, get: function () { return HmacLinkSigner; } });
