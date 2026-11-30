"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.EmailConnector = void 0;
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// The e-mail connector (channel `email`, profile `email`; docs/connectors.md, lot N2). Outbound: a plan becomes one
// e-mail through the injected `EmailSender`, its signed actions written as links to the host app. Inbound: the provider's
// webhook, authenticated by the injected adapter, becomes reply texts and attachment refs. It sets no trust, stores no
// file, sends no SMTP of its own and keeps no conversation state. It has no `edit` / `delete`: an e-mail cannot be changed.
const index_js_1 = require("../../core/cjs/index.js");
const ids_js_1 = require("./ids.js");
const inbound_js_1 = require("./inbound.js");
const outbound_js_1 = require("./outbound.js");
const DEFAULT_MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024;
const DEFAULT_MAX_INBOUND_FILES = 10;
const INSTANCE = /^[A-Za-z0-9_.-]{1,64}$/;
function checkedConfig(config) {
    if (!INSTANCE.test(config.instance) || !(0, index_js_1.isAudience)(`email:${config.instance}`))
        throw new Error('EmailConnector: invalid instance');
    if (config.messageIdDomain !== config.messageIdDomain.toLowerCase() || !(0, ids_js_1.isMailDomain)(config.messageIdDomain))
        throw new Error('EmailConnector: the Message-ID domain is a lower-case DNS name');
    if (config.messageIdKey.length < 32)
        throw new Error('EmailConnector: the Message-ID key is 32 bytes or more');
    if (config.fallbackSubject.trim() === '')
        throw new Error('EmailConnector: a fallback subject is required');
}
class EmailConnector {
    channel = 'email';
    profile = 'email';
    instance;
    #config;
    #compose;
    #inbound;
    /** Throws at construction on a bad configuration (a setup error, never at run time). */
    constructor(config) {
        checkedConfig(config);
        if (!(0, index_js_1.isChannelKind)(this.channel))
            throw new Error('EmailConnector: invalid channel');
        this.instance = config.instance;
        this.#config = config;
        const maxBytes = config.maxAttachmentBytes ?? DEFAULT_MAX_ATTACHMENT_BYTES;
        this.#compose = { ...config, maxAttachmentBytes: maxBytes, noticeLang: config.noticeLang ?? 'fr', redact: config.redactor ?? index_js_1.maskKnownSecrets };
        this.#inbound = {
            channel: this.channel, profile: this.profile, instance: this.instance, messageIdDomain: config.messageIdDomain,
            maxFiles: config.maxInboundAttachments ?? DEFAULT_MAX_INBOUND_FILES, maxFileBytes: maxBytes, requireSenderAuth: config.requireSenderAuth ?? true,
        };
    }
    verifyWebhook(request) {
        return this.#config.inbound.verify(request);
    }
    parseUpdate(update, context) {
        if (!(0, index_js_1.isVerified)(update))
            throw new Error('parseUpdate: unverified update');
        const mails = this.#config.inbound.normalize(update.body);
        if (mails.length === 0)
            return [{ type: 'ignored', code: 'MALFORMED_MAIL' }];
        return mails.flatMap((mail) => (0, inbound_js_1.parseMail)(mail, this.#inbound, context));
    }
    execute(request) {
        return (0, outbound_js_1.executeEmail)(this.#compose, request);
    }
    /**
     * The host's link route calls this first with the URL it was reached at: `{ ok: true, data }` where `data` is the signed
     * payload for `resolvePress(connector, { envelope, data, origin }, deps)` (which checks its MAC and expiry), or a refusal.
     * A route that acts on a GET is wrong (mail scanners open links): it shows a confirmation and presses on the POST.
     */
    verifyLink(url) {
        return this.#config.links.verify(url);
    }
}
Object.defineProperty(exports, "EmailConnector", { enumerable: true, get: function () { return EmailConnector; } });
