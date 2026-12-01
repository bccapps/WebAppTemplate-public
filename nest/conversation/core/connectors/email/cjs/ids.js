"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.HKDF_LABEL_EMAIL_MESSAGE_IDS = exports.HKDF_LABEL_EMAIL_LINKS = void 0;
Object.defineProperty(exports, "emailKeys", { enumerable: true, get: function () { return emailKeys; } });
Object.defineProperty(exports, "isMailDomain", { enumerable: true, get: function () { return isMailDomain; } });
Object.defineProperty(exports, "mailboxOf", { enumerable: true, get: function () { return mailboxOf; } });
Object.defineProperty(exports, "mailboxDomain", { enumerable: true, get: function () { return mailboxDomain; } });
Object.defineProperty(exports, "bareMessageId", { enumerable: true, get: function () { return bareMessageId; } });
Object.defineProperty(exports, "mintMessageId", { enumerable: true, get: function () { return mintMessageId; } });
Object.defineProperty(exports, "isOwnMessageId", { enumerable: true, get: function () { return isOwnMessageId; } });
Object.defineProperty(exports, "singleLine", { enumerable: true, get: function () { return singleLine; } });
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// Identifiers and addresses of the e-mail connector: deterministic keyed Message-IDs (idempotence and threading), mailbox
// parsing, and single-line header text. Everything that ends up in a header goes through here, so no CR / LF can reach one.
const node_crypto_1 = require("node:crypto");
const index_js_1 = require("../../core/cjs/index.js");
/** Fixed HKDF labels (docs/connectors.md §4: never a hand-written string; a changed label breaks every link and Message-ID already sent). */
exports.HKDF_LABEL_EMAIL_LINKS = 'email.links';
exports.HKDF_LABEL_EMAIL_MESSAGE_IDS = 'email.messageIds';
function emailKeys(master) {
    return { links: (0, index_js_1.deriveKey)(master, exports.HKDF_LABEL_EMAIL_LINKS), messageIds: (0, index_js_1.deriveKey)(master, exports.HKDF_LABEL_EMAIL_MESSAGE_IDS) };
}
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const LOCAL_PART = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]{1,64}$/;
const MESSAGE_ID_LOCAL = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]{1,200}$/;
const OWN_LOCAL = /^vcc\.[0-9a-f]{32}$/;
const MAX_ADDRESS = 254;
const MAX_MESSAGE_ID = 255;
/** True for a lower-case DNS name of two labels or more (the Message-ID domain; no IP literal, no underscore). */
function isMailDomain(domain) {
    if (domain.length > 253)
        return false;
    const labels = domain.split('.');
    return labels.length >= 2 && labels.every((label) => LABEL.test(label));
}
function validAddress(value) {
    const at = value.lastIndexOf('@');
    if (at < 1 || value.length > MAX_ADDRESS)
        return false;
    const local = value.slice(0, at);
    if (!LOCAL_PART.test(local) || local.startsWith('.') || local.endsWith('.') || local.includes('..'))
        return false;
    return isMailDomain(value.slice(at + 1).toLowerCase());
}
/** A quoted string (`"Doe, John"`, `\"` escapes included): a display name, set aside before the mailbox is looked for. */
const QUOTED_STRING = /"(?:[^"\\]|\\.)*"/g;
/** `<phrase> <addr-spec>`: exactly one pair of angle brackets, at the end. */
const ANGLE_ADDR = /^([^<>]*)<([^<>]*)>\s*$/;
/**
 * The ONE mailbox of a bare address or of `Name <addr>`; null unless the value holds exactly one. Quoted display names set
 * aside, there must be a single `<…>` with no `@`, `,` or unpaired quote outside it, or no angle bracket at all (a bare
 * address). A list (`<a@evil.example>, <b@victim.example>`) is refused, never read as one of its addresses: the `From`
 * the relay judged (DMARC) might not be the mailbox the host acts on (RB3 C9.1). No IDN, no group, no list, no comment.
 */
function mailboxOf(value) {
    if (typeof value !== 'string' || value.length > 998)
        return null;
    const outer = value.replace(QUOTED_STRING, ' ');
    const angled = ANGLE_ADDR.exec(outer);
    if (angled !== null && /[@,"]/.test(angled[1] ?? ''))
        return null;
    // No single `<…>`: the whole value must be one bare address (an angle bracket, a comma or a blank fails `validAddress`).
    const address = (angled === null ? value : angled[2] ?? '').trim();
    return validAddress(address) ? { address, normalized: address.toLowerCase() } : null;
}
/** The lower-case domain of a mailbox (after its last `@`): the domain a DMARC verdict must have been judged on. */
function mailboxDomain(mailbox) {
    return mailbox.normalized.slice(mailbox.normalized.lastIndexOf('@') + 1);
}
/** A Message-ID without its angle brackets (`local@domain`), or null when it is not a well-formed one (header injection included). */
function bareMessageId(value) {
    if (typeof value !== 'string')
        return null;
    const trimmed = value.trim();
    const id = trimmed.startsWith('<') && trimmed.endsWith('>') ? trimmed.slice(1, -1) : trimmed;
    const at = id.lastIndexOf('@');
    if (at < 1 || id.length > MAX_MESSAGE_ID)
        return null;
    return MESSAGE_ID_LOCAL.test(id.slice(0, at)) && /^[A-Za-z0-9.-]{1,253}$/.test(id.slice(at + 1)) ? id : null;
}
function framed(fields) {
    return ['vcc.email.msgid.v1', ...fields.map((field) => `${field.length}:${field}`)].join('|');
}
/**
 * The Message-ID of a delivery: `vcc.<32 hex>@<domain>`, the same for the same (instance, delivery key) (a retry sends the
 * same id, so a duplicate is recognisable), unguessable without the key (a reply's `In-Reply-To` is a hint only the host
 * resolves, but a forged one costs the key). Contains neither the key nor an address.
 */
function mintMessageId(key, domain, instance, deliveryKey) {
    const hex = (0, node_crypto_1.createHmac)('sha256', key).update(framed([instance, deliveryKey]), 'utf8').digest('hex').slice(0, 32);
    return `vcc.${hex}@${domain}`;
}
/** True for a Message-ID this connector minted for `domain` (the only `In-Reply-To` it turns into a thread hint). */
function isOwnMessageId(id, domain) {
    const at = id.lastIndexOf('@');
    return at > 0 && OWN_LOCAL.test(id.slice(0, at)) && id.slice(at + 1).toLowerCase() === domain;
}
/** `text` on one line, control characters (CR, LF, NUL, U+2028 / U+2029, bidi overrides included) gone, runs of blanks folded, cut to `max` characters. */
function singleLine(text, max) {
    const folded = text.replace(/[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]+/gu, ' ').replace(/\s+/g, ' ').trim();
    const chars = Array.from(folded);
    return chars.length <= max ? folded : `${chars.slice(0, max - 1).join('')}…`;
}
