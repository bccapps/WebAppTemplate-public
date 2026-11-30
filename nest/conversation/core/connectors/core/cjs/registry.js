"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ConnectorRegistry = exports.DEFAULT_MAX_INSTANCES_PER_CHANNEL = void 0;
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// The connector registry behind the core's `Deliver` port, keyed by (channel, instance): a channel may have several
// instances (AgentHub: one Telegram bot of the operator and up to 50 personal bots, each with its own token, offset and
// button audience `channel:instance`). It SATISFIES `ConnectorRegistry` of `@vx/conversation-nest`
// (kits/nest/src/actions/ports.ts: `connectorFor(channel) → { deliver(request) }`) structurally, so the kit is used
// as it is: `ConversationKitModule.forRoot({ connectors: registry, … })`. A `DeliverRequest` names only a channel, so the
// HOST says which instance a delivery goes through (`DeliveryTarget.instance`, the bot the conversation lives on); without
// one the channel's default instance is used (the one registered with `default: true`, or the only one while the channel has
// never held a second instance or a named default), and when the channel needs an explicit default and has none alive the
// delivery is refused (`INSTANCE_REQUIRED`) rather than sent through a bot the recipient never spoke to. `deliver` resolves the recipient through the host, refuses a second delivery under the same key (`duplicate`) and an `edit` to a connector that cannot edit
// (`EDIT_UNSUPPORTED`: the host sends a changed state under a NEW key), masks the plan (RB3 e), signs the buttons, runs
// `execute` or `edit`, makes the result contract-safe, lets the host record what was sent, traces — and never throws
// (whatever fails inside, a host, the redactor, the codec or the connector, ends as a failed result through `#finish`).
const buttons_js_1 = require("./buttons.js");
const delivery_js_1 = require("./delivery.js");
const redaction_js_1 = require("./redaction.js");
const refs_js_1 = require("./refs.js");
const trace_js_1 = require("./trace.js");
/** Instances one channel may hold when `maxInstancesPerChannel` is not given. */
exports.DEFAULT_MAX_INSTANCES_PER_CHANNEL = 64;
const MAX_INSTANCES_LIMIT = 1024;
class ConnectorRegistry {
    #connectors = new Map();
    #defaults = new Map();
    /** Channels that need an explicit default: they held a second instance or a `default: true`. Never cleared (fail closed). */
    #explicitDefault = new Set();
    #maxInstances;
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
        const max = options.maxInstancesPerChannel ?? exports.DEFAULT_MAX_INSTANCES_PER_CHANNEL;
        if (!Number.isInteger(max) || max < 1 || max > MAX_INSTANCES_LIMIT)
            throw new Error(`ConnectorRegistry: maxInstancesPerChannel is an integer from 1 to ${MAX_INSTANCES_LIMIT}`);
        this.#maxInstances = max;
    }
    /**
     * Adds a connector under its `(channel, instance)`. The same pair twice, an experimental one not allowed, a channel or an
     * instance that cannot form a button audience (`channel:instance`), a second default for a channel, or more instances than
     * `maxInstancesPerChannel`, is a setup error (throws): never at delivery time.
     */
    register(connector, options = {}) {
        const { channel, instance } = connector;
        if (!(0, refs_js_1.isChannelKind)(channel))
            throw new Error('ConnectorRegistry: a channel kind is lower case without ":" (a-z, 0-9, _ -, 32 characters at most)');
        if (!(0, buttons_js_1.isAudience)((0, buttons_js_1.audienceOf)(connector)))
            throw new Error(`ConnectorRegistry: the instance of ${channel} cannot form a button audience ([A-Za-z0-9_.:-], 128 characters in all)`);
        if (connector.experimental === true && !this.#allowExperimental.has(channel)) {
            throw new Error(`ConnectorRegistry: ${channel} is experimental and not enabled (allowExperimental)`);
        }
        const instances = this.#connectors.get(channel) ?? new Map();
        if (instances.has(instance))
            throw new Error(`ConnectorRegistry: a connector for ${channel}:${instance} is already registered`);
        if (instances.size >= this.#maxInstances)
            throw new Error(`ConnectorRegistry: ${channel} already holds ${this.#maxInstances} instances (maxInstancesPerChannel)`);
        if (options.default === true && this.#defaults.has(channel))
            throw new Error(`ConnectorRegistry: ${channel} already has a default instance`);
        if (options.default === true || instances.size >= 1)
            this.#explicitDefault.add(channel);
        instances.set(instance, connector);
        this.#connectors.set(channel, instances);
        if (options.default === true)
            this.#defaults.set(channel, instance);
        return this;
    }
    /**
     * Removes one instance (a personal bot deleted); true when it was there. The default is dropped with it, and the channel KEEPS
     * needing an explicit default: with the operator's instance gone, the personal one left is NOT promoted (an undirected delivery
     * is `INSTANCE_REQUIRED` until a default is registered again).
     */
    unregister(channel, instance) {
        const instances = this.#connectors.get(channel);
        if (instances === undefined || !instances.delete(instance))
            return false;
        if (this.#defaults.get(channel) === instance)
            this.#defaults.delete(channel);
        if (instances.size === 0)
            this.#connectors.delete(channel);
        return true;
    }
    /** The instances registered for a channel, in registration order. */
    instances(channel) {
        return [...(this.#connectors.get(channel)?.keys() ?? [])];
    }
    /** The connector of `(channel, instance)`; without `instance`, the channel's default one (undefined when it has none). */
    connector(channel, instance) {
        const instances = this.#connectors.get(channel);
        if (instances === undefined)
            return undefined;
        if (instance !== undefined)
            return instances.get(instance);
        return this.#defaultOf(channel, instances);
    }
    /** The default instance: the one registered with `default: true`; else the only one, unless the channel needs an explicit default (then none). */
    #defaultOf(channel, instances) {
        const named = this.#defaults.get(channel);
        if (named !== undefined)
            return instances.get(named);
        if (this.#explicitDefault.has(channel))
            return undefined;
        const [only, ...others] = instances.values();
        return others.length === 0 ? only : undefined;
    }
    /** `@vx/conversation-nest`'s `ConnectorRegistry.connectorFor`: undefined for a channel with no instance (the kit answers `unavailable`). The instance is the host's (`DeliveryTarget.instance`). */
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
        return this.#finish(request, attempt);
    }
    async #attempt(request) {
        const step = await this.#prepare(request);
        if (!step.ok)
            return { result: step.result, sent: [], handles: [], ...(step.instance === undefined ? {} : { instance: step.instance }) };
        const outcome = await this.#run(request, step.prepared);
        const { result, sent } = (typeof outcome === 'object' && outcome !== null ? outcome : {});
        const refs = Array.isArray(sent) ? sent.filter((ref) => typeof ref === 'string') : [];
        return { result: (0, delivery_js_1.sanitizeResult)(result, this.#redact), sent: refs, handles: step.prepared.handles, instance: step.prepared.connector.instance };
    }
    /** The connector a delivery goes through, or the failure code: an unknown instance is `NO_CONNECTOR`, no live explicit default where one is needed `INSTANCE_REQUIRED`. */
    #pick(channel, instances, named) {
        if (named !== undefined)
            return (typeof named === 'string' ? instances.get(named) : undefined) ?? 'NO_CONNECTOR';
        return this.#defaultOf(channel, instances) ?? 'INSTANCE_REQUIRED';
    }
    async #prepare(request) {
        const instances = this.#connectors.get(request.channel);
        if (instances === undefined)
            return { ok: false, result: (0, delivery_js_1.failedResult)('permanent', 'NO_CONNECTOR') };
        if (request.edit && [...instances.values()].every((candidate) => candidate.edit === undefined))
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
        const named = target.instance;
        const connector = this.#pick(request.channel, instances, named);
        if (typeof connector === 'string')
            return { ok: false, result: (0, delivery_js_1.failedResult)('permanent', connector), ...(typeof named === 'string' && (0, buttons_js_1.isAudience)(named) ? { instance: named } : {}) };
        const refused = (result) => ({ ok: false, result, instance: connector.instance });
        if (request.edit && connector.edit === undefined)
            return refused((0, delivery_js_1.failedResult)('permanent', 'EDIT_UNSUPPORTED'));
        if (target.delivered !== undefined && !request.edit)
            return refused({ status: 'duplicate' });
        const plan = (0, redaction_js_1.redactDeep)(request.plan, this.#redact);
        if (plan.buttons.length > 0 && this.#buttons === undefined)
            return refused((0, delivery_js_1.failedResult)('permanent', 'NO_BUTTON_CODEC'));
        if (this.#buttons === undefined)
            return { ok: true, prepared: { connector, target, plan, buttons: [], handles: [] } };
        const signed = (0, buttons_js_1.signPlanButtons)(this.#buttons, (0, buttons_js_1.audienceOf)(connector), plan, target.cards, target.buttonsExpireAt);
        if (!signed.ok)
            return refused((0, delivery_js_1.failedResult)('permanent', signed.code));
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
    async #finish(request, attempt) {
        const { result, sent, handles, instance } = attempt;
        const named = instance === undefined ? {} : { instance };
        try {
            await this.#host.record(request, { channel: request.channel, ...named, result, sent, handles });
        }
        catch {
            this.#tracer.emit('conv.connector.record_failed', 'error', { channel: request.channel, ...named, requestId: request.requestId });
        }
        const fields = { channel: request.channel, ...named, requestId: request.requestId, status: result.status, edit: request.edit };
        this.#tracer.emit('conv.connector.delivered', result.status === 'failed' ? 'warn' : 'info', result.code === undefined ? fields : { ...fields, code: result.code });
        return result;
    }
}
Object.defineProperty(exports, "ConnectorRegistry", { enumerable: true, get: function () { return ConnectorRegistry; } });
