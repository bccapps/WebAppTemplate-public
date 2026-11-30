"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ConnectorRegistry = void 0;
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// The connector registry behind the core's `Deliver` port. It SATISFIES `ConnectorRegistry` of `@vx/conversation-nest`
// (kits/nest/src/actions/ports.ts: `connectorFor(channel) → { deliver(request) }`) structurally, so the kit is used
// as it is: `ConversationKitModule.forRoot({ connectors: registry, … })`. `deliver` resolves the recipient through the
// host, refuses a second delivery under the same key (`duplicate`) and an `edit` to a connector that cannot edit
// (`EDIT_UNSUPPORTED`: the host sends a changed state under a NEW key), masks the plan (RB3 e), signs the buttons, runs
// `execute` or `edit`, makes the result contract-safe, lets the host record what was sent, traces — and never throws
// (whatever fails inside, a host, the redactor, the codec or the connector, ends as a failed result through `#finish`).
const buttons_js_1 = require("./buttons.js");
const delivery_js_1 = require("./delivery.js");
const redaction_js_1 = require("./redaction.js");
const refs_js_1 = require("./refs.js");
const trace_js_1 = require("./trace.js");
class ConnectorRegistry {
    #connectors = new Map();
    #host;
    #buttons;
    #redact;
    #tracer;
    #allowExperimental;
    constructor(options) {
        this.#host = options.host;
        this.#buttons = options.buttons;
        this.#redact = options.redactor ?? redaction_js_1.maskKnownSecrets;
        this.#tracer = options.tracer ?? new trace_js_1.ConnectorTracer();
        this.#allowExperimental = new Set(options.allowExperimental ?? []);
    }
    /**
     * Adds a connector under its `channel`. Two for one channel, an experimental one not allowed, a channel or an
     * instance that cannot form a button audience (`channel:instance`), is a setup error (throws): never at delivery time.
     */
    register(connector) {
        if (!(0, refs_js_1.isChannelKind)(connector.channel))
            throw new Error('ConnectorRegistry: a channel kind is lower case without ":" (a-z, 0-9, _ -, 32 characters at most)');
        if (!(0, buttons_js_1.isAudience)((0, buttons_js_1.audienceOf)(connector)))
            throw new Error(`ConnectorRegistry: the instance of ${connector.channel} cannot form a button audience ([A-Za-z0-9_.:-], 128 characters in all)`);
        if (connector.experimental === true && !this.#allowExperimental.has(connector.channel)) {
            throw new Error(`ConnectorRegistry: ${connector.channel} is experimental and not enabled (allowExperimental)`);
        }
        if (this.#connectors.has(connector.channel))
            throw new Error(`ConnectorRegistry: a connector for ${connector.channel} is already registered`);
        this.#connectors.set(connector.channel, connector);
        return this;
    }
    connector(channel) {
        return this.#connectors.get(channel);
    }
    /** `@vx/conversation-nest`'s `ConnectorRegistry.connectorFor`: undefined for an unknown channel (the kit answers `unavailable`). */
    connectorFor(channel) {
        if (!this.#connectors.has(channel))
            return undefined;
        return { deliver: (request) => this.deliver(request) };
    }
    /** Executes one `DeliverRequest`. Never throws: an unexpected failure is `failed/transient/DELIVER_FAILED`, recorded and traced like any other. */
    async deliver(request) {
        let attempt;
        try {
            attempt = await this.#attempt(request);
        }
        catch {
            attempt = { result: (0, delivery_js_1.failedResult)('transient', 'DELIVER_FAILED'), sent: [], handles: [] };
        }
        return this.#finish(request, attempt.result, attempt.sent, attempt.handles);
    }
    async #attempt(request) {
        const step = await this.#prepare(request);
        if (!step.ok)
            return { result: step.result, sent: [], handles: [] };
        const outcome = await this.#run(request, step.prepared);
        const { result, sent } = (typeof outcome === 'object' && outcome !== null ? outcome : {});
        const refs = Array.isArray(sent) ? sent.filter((ref) => typeof ref === 'string') : [];
        return { result: (0, delivery_js_1.sanitizeResult)(result, this.#redact), sent: refs, handles: step.prepared.handles };
    }
    async #prepare(request) {
        const connector = this.#connectors.get(request.channel);
        if (connector === undefined)
            return { ok: false, result: (0, delivery_js_1.failedResult)('permanent', 'NO_CONNECTOR') };
        if (request.edit && connector.edit === undefined)
            return { ok: false, result: (0, delivery_js_1.failedResult)('permanent', 'EDIT_UNSUPPORTED') };
        let target;
        try {
            target = await this.#host.resolve(request);
        }
        catch {
            return { ok: false, result: (0, delivery_js_1.failedResult)('transient', 'HOST_RESOLVE_FAILED') };
        }
        if (target === undefined)
            return { ok: false, result: (0, delivery_js_1.failedResult)('permanent', 'NO_TARGET') };
        if (target.delivered !== undefined && !request.edit)
            return { ok: false, result: { status: 'duplicate' } };
        const plan = (0, redaction_js_1.redactDeep)(request.plan, this.#redact);
        if (plan.buttons.length > 0 && this.#buttons === undefined)
            return { ok: false, result: (0, delivery_js_1.failedResult)('permanent', 'NO_BUTTON_CODEC') };
        if (this.#buttons === undefined)
            return { ok: true, prepared: { connector, target, plan, buttons: [], handles: [] } };
        const signed = (0, buttons_js_1.signPlanButtons)(this.#buttons, (0, buttons_js_1.audienceOf)(connector), plan, target.cards, target.buttonsExpireAt);
        if (!signed.ok)
            return { ok: false, result: (0, delivery_js_1.failedResult)('permanent', signed.code) };
        return { ok: true, prepared: { connector, target, plan, buttons: signed.buttons, handles: signed.handles } };
    }
    async #run(request, prepared) {
        const { connector, target, plan, buttons } = prepared;
        const base = { target: target.target, key: request.key, ...(target.conversationId === undefined ? {} : { conversationId: target.conversationId }), plan, buttons };
        try {
            if (request.edit && target.delivered !== undefined && connector.edit !== undefined) {
                return await connector.edit({ ...base, previous: target.delivered });
            }
            return await connector.execute(base);
        }
        catch {
            return { result: (0, delivery_js_1.failedResult)('transient', 'CONNECTOR_THREW'), sent: [] };
        }
    }
    async #finish(request, result, sent, handles) {
        try {
            await this.#host.record(request, { result, sent, handles });
        }
        catch {
            this.#tracer.emit('conv.connector.record_failed', 'error', { channel: request.channel, requestId: request.requestId });
        }
        const fields = { channel: request.channel, requestId: request.requestId, status: result.status, edit: request.edit };
        this.#tracer.emit('conv.connector.delivered', result.status === 'failed' ? 'warn' : 'info', result.code === undefined ? fields : { ...fields, code: result.code });
        return result;
    }
}
exports.ConnectorRegistry = ConnectorRegistry;
