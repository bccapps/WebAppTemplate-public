"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.WebhookConnector = void 0;
Object.defineProperty(exports, "webhookConnectorForTests", { enumerable: true, get: function () { return webhookConnectorForTests; } });
const index_js_1 = require("../../core/cjs/index.js");
const envelope_js_1 = require("./envelope.js");
const signature_js_1 = require("./signature.js");
/** Guards the test factory attached to an options object: the ONLY way a custom resolver reaches a connector. */
const SEAM_GUARDS = new WeakMap();
/**
 * TESTS ONLY. Not exported by `index.ts` (the package exposes `.` alone) and not an option: a connector for a test that needs
 * a name resolved to a local server. A production host has no way to replace the resolver or the blocked ranges.
 */
function webhookConnectorForTests(options, guard) {
    const own = { ...options };
    SEAM_GUARDS.set(own, guard);
    return new WebhookConnector(own);
}
const DEFAULTS = { timeoutMs: 10_000, maxRequestBytes: 256 * 1024, maxResponseBytes: 16 * 1024 };
const MAX_TIMEOUT_MS = 60_000;
const KEY_SHAPE = /^[A-Za-z0-9_.:-]{1,260}$/;
const CONVERSATION_SHAPE = /^[A-Za-z0-9_.:-]{1,128}$/;
const INSTANCE_SHAPE = /^[A-Za-z0-9_.-]{1,64}$/;
const USER_AGENT = 'vx-conversation-core-webhook/1';
function positive(name, value, fallback, max) {
    const chosen = value ?? fallback;
    if (!Number.isInteger(chosen) || chosen < 1 || chosen > max)
        throw new Error(`WebhookConnector: ${name} must be an integer from 1 to ${max}`);
    return chosen;
}
class WebhookConnector {
    channel = 'webhook';
    profile = 'webhook';
    instance;
    #secrets;
    #client;
    #now;
    #timeoutMs;
    #maxRequestBytes;
    #maxResponseBytes;
    #redact;
    #tracer;
    constructor(options) {
        this.instance = options.instance ?? 'default';
        if (!INSTANCE_SHAPE.test(this.instance))
            throw new Error('WebhookConnector: instance must match [A-Za-z0-9_.-], 64 characters at most');
        this.#secrets = options.secrets;
        this.#client = (0, index_js_1.guardedHttpClient)(SEAM_GUARDS.get(options) ?? (0, index_js_1.defaultAddressGuard)(options.guard?.allowPrivate === true));
        this.#now = options.now ?? Date.now;
        this.#timeoutMs = positive('timeoutMs', options.timeoutMs, DEFAULTS.timeoutMs, MAX_TIMEOUT_MS);
        this.#maxRequestBytes = positive('maxRequestBytes', options.maxRequestBytes, DEFAULTS.maxRequestBytes, 16 * 1024 * 1024);
        this.#maxResponseBytes = positive('maxResponseBytes', options.maxResponseBytes, DEFAULTS.maxResponseBytes, 1024 * 1024);
        this.#redact = options.redactor ?? index_js_1.maskKnownSecrets;
        this.#tracer = options.tracer ?? new index_js_1.ConnectorTracer();
    }
    /** A webhook channel receives nothing: every call is refused (`NOT_SUPPORTED`), before any read. */
    verifyWebhook(_request) {
        return { ok: false, code: 'NOT_SUPPORTED' };
    }
    /** No inbound: an update (only reachable through a forged call to `parseUpdate`) yields no event. */
    parseUpdate(update, _context) {
        if (!(0, index_js_1.isVerified)(update))
            throw new Error('parseUpdate: unverified update');
        return [{ type: 'ignored', code: 'NO_INBOUND' }];
    }
    /** Never throws. `sent` carries the delivery key as the ref of what was sent (no channel message exists to name). */
    async execute(request) {
        const started = this.#now();
        let result;
        try {
            result = await this.#deliver(request);
        }
        catch {
            result = (0, index_js_1.failedResult)('transient', 'WEBHOOK_FAILED');
        }
        this.#tracer.emit('conv.connector.webhook_sent', result.status === 'sent' ? 'info' : 'warn', {
            channel: this.channel, delivery: request.key, status: result.status, ms: Math.max(0, this.#now() - started), ...(result.code === undefined ? {} : { code: result.code }),
        });
        return { result, sent: result.status === 'sent' ? [request.key] : [] };
    }
    async #deliver(request) {
        const signed = await this.#sign(request);
        if (!signed.ok)
            return signed.result;
        const response = await this.#client.request({
            method: 'POST', url: request.target.address, headers: signed.headers, body: signed.body,
            timeoutMs: this.#timeoutMs, maxBodyBytes: this.#maxResponseBytes, sourceId: `${this.channel}:${this.instance}`,
        });
        return (0, index_js_1.classifyHttp)(response, this.#now());
    }
    async #sign(request) {
        const { key, target, conversationId } = request;
        if (!KEY_SHAPE.test(key))
            return refused('permanent', 'KEY_INVALID');
        if (conversationId !== undefined && !CONVERSATION_SHAPE.test(conversationId))
            return refused('permanent', 'CONVERSATION_INVALID');
        const found = await this.#secretsFor(target.address);
        if (!found.ok)
            return found;
        const nowMs = this.#now();
        const body = JSON.stringify((0, index_js_1.redactDeep)((0, envelope_js_1.buildEnvelope)(request, nowMs), this.#redact));
        if (Buffer.byteLength(body) > this.#maxRequestBytes)
            return refused('permanent', 'PAYLOAD_TOO_LARGE');
        const { timestamp, signature } = (0, signature_js_1.signWebhook)(found.secrets, Math.floor(nowMs / 1000), body);
        const headers = {
            'content-type': 'application/json', 'user-agent': USER_AGENT,
            [signature_js_1.HEADER_TIMESTAMP]: timestamp, [signature_js_1.HEADER_SIGNATURE]: signature, [signature_js_1.HEADER_IDEMPOTENCY]: key,
        };
        return { ok: true, headers, body };
    }
    /** The usable secrets, or the failed result that says why there are none. */
    async #secretsFor(address) {
        let found;
        try {
            found = await this.#secrets.secretsFor(address);
        }
        catch {
            return refused('transient', 'SECRET_STORE_FAILED');
        }
        if (!Array.isArray(found) || found.length === 0)
            return refused('permanent', 'NO_SECRET');
        const secrets = found;
        if (!secrets.every((secret) => typeof secret === 'string' && secret.length >= signature_js_1.MIN_SECRET_CHARS))
            return refused('permanent', 'SECRET_WEAK');
        return { ok: true, secrets };
    }
}
Object.defineProperty(exports, "WebhookConnector", { enumerable: true, get: function () { return WebhookConnector; } });
function refused(failure, code) {
    return { ok: false, result: (0, index_js_1.failedResult)(failure, code) };
}
