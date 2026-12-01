"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.HmacInboundAdapter = void 0;
Object.defineProperty(exports, "mailOfBody", { enumerable: true, get: function () { return mailOfBody; } });
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// The generic inbound adapter: a relay (the host's own inbound route, a small worker in front of a provider) POSTs one
// JSON object per received mail and signs it:
//   <signatureHeader>: sha256=<hex HMAC-SHA256(secret, "<timestamp>." + raw body)>      (default `x-vx-mail-signature`)
//   <timestampHeader>: <seconds since the epoch>                                         (default `x-vx-mail-timestamp`)
// `timestampHeader: null` signs the raw body alone (no replay window: the core's `updateRef` dedupe is then the only
// protection against a replayed webhook). The body is the JSON of `InboundMail`; unknown fields are ignored. The relay
// must also state the sender verdict (`authentication.dmarc`, see `EmailConnectorConfig.requireSenderAuth`; optionally the
// domain it was judged on, `authentication.dmarcDomain`), refuse a `From` with more than one address, and may pass
// `returnPath`, `isReport`, `listId`, `autoReplyHeader` (machine mail, ignored). The signature is checked before the timestamp.
const index_js_1 = require("../../core/cjs/index.js");
const HEADER_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;
const MAX_FIELD = 998;
const MAX_REFERENCES = 50;
const MAX_ATTACHMENTS = 100;
function isFields(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function bounded(value) {
    return typeof value === 'string' && value.length <= MAX_FIELD ? value : undefined;
}
function referencesOf(value) {
    const items = typeof value === 'string' ? value.split(/\s+/).filter((item) => item !== '') : value;
    if (!Array.isArray(items) || items.length > MAX_REFERENCES)
        return undefined;
    const refs = items.flatMap((item) => bounded(item) ?? []);
    return refs.length === items.length ? refs : undefined;
}
function attachmentOf(value) {
    if (!isFields(value))
        return null;
    const { ref, mime, name, size } = value;
    return typeof ref === 'string' && typeof mime === 'string' && typeof name === 'string' && typeof size === 'number' ? { ref, mime, name, size } : null;
}
function verdictsOf(value) {
    if (!isFields(value))
        return undefined;
    const verdicts = {};
    for (const key of ['dmarc', 'dkim', 'spf']) {
        const verdict = value[key];
        if (typeof verdict === 'string')
            verdicts[key] = verdict.toLowerCase().slice(0, 32);
    }
    if (typeof value.dmarcDomain === 'string')
        verdicts.dmarcDomain = value.dmarcDomain.toLowerCase().slice(0, 254);
    return verdicts;
}
/** One generic mail body to `InboundMail`, or null when it is not one. */
function mailOfBody(body) {
    if (!isFields(body))
        return null;
    const messageId = bounded(body.messageId);
    const from = bounded(body.from);
    if (messageId === undefined || from === undefined)
        return null;
    const rawFiles = Array.isArray(body.attachments) ? body.attachments.slice(0, MAX_ATTACHMENTS) : [];
    const attachments = rawFiles.flatMap((file) => attachmentOf(file) ?? []);
    const inReplyTo = bounded(body.inReplyTo);
    const references = referencesOf(body.references);
    const autoSubmitted = bounded(body.autoSubmitted);
    const precedence = bounded(body.precedence);
    const returnPath = bounded(body.returnPath);
    const listId = bounded(body.listId);
    const autoReplyHeader = bounded(body.autoReplyHeader);
    const authentication = verdictsOf(body.authentication);
    return {
        messageId, from, attachments,
        ...(typeof body.text === 'string' ? { text: body.text } : {}),
        ...(inReplyTo === undefined ? {} : { inReplyTo }),
        ...(references === undefined ? {} : { references }),
        ...(autoSubmitted === undefined ? {} : { autoSubmitted }),
        ...(precedence === undefined ? {} : { precedence }),
        ...(returnPath === undefined ? {} : { returnPath }),
        ...(listId === undefined ? {} : { listId }),
        ...(autoReplyHeader === undefined ? {} : { autoReplyHeader }),
        ...(body.isReport === true ? { isReport: true } : {}),
        ...(authentication === undefined ? {} : { authentication }),
    };
}
/** The generic HMAC-signed JSON scheme (see the header of this file). */
class HmacInboundAdapter {
    #options;
    #signatureHeader;
    #timestampHeader;
    constructor(options) {
        if (options.secret.length < 32)
            throw new Error('HmacInboundAdapter: the secret is 32 bytes or more');
        this.#signatureHeader = (options.signatureHeader ?? 'x-vx-mail-signature').toLowerCase();
        this.#timestampHeader = options.timestampHeader === null ? null : (options.timestampHeader ?? 'x-vx-mail-timestamp').toLowerCase();
        if (!HEADER_NAME.test(this.#signatureHeader) || (this.#timestampHeader !== null && !HEADER_NAME.test(this.#timestampHeader))) {
            throw new Error('HmacInboundAdapter: invalid header name');
        }
        this.#options = options;
    }
    verify(request) {
        if (request.method.toUpperCase() !== 'POST')
            return { ok: false, code: 'BAD_METHOD' };
        const signature = (0, index_js_1.headerOf)(request, this.#signatureHeader);
        const timestamp = this.#timestampHeader === null ? '' : (0, index_js_1.headerOf)(request, this.#timestampHeader);
        if (signature === undefined || timestamp === undefined)
            return { ok: false, code: 'MISSING_SIGNATURE' };
        const prefix = this.#timestampHeader === null ? Buffer.alloc(0) : Buffer.from(`${timestamp}.`, 'utf8');
        const message = Buffer.concat([prefix, request.rawBody]);
        // The signature first: `STALE_TIMESTAMP` is only ever said of an authentic request (a stranger learns nothing of the window).
        if (!(0, index_js_1.verifyHmacSignature)({ secret: this.#options.secret, message, signature, prefix: 'sha256=' }))
            return { ok: false, code: 'BAD_SIGNATURE' };
        if (this.#timestampHeader !== null && !(0, index_js_1.withinReplayWindow)(timestamp, this.#options.now(), this.#options.replayWindowMs))
            return { ok: false, code: 'STALE_TIMESTAMP' };
        return { ok: true };
    }
    normalize(body) {
        const mail = mailOfBody(body);
        return mail === null ? [] : [mail];
    }
}
Object.defineProperty(exports, "HmacInboundAdapter", { enumerable: true, get: function () { return HmacInboundAdapter; } });
