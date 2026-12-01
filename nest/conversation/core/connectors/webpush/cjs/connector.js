"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.WebPushConnector = void 0;
Object.defineProperty(exports, "webPushConnectorForTests", { enumerable: true, get: function () { return webPushConnectorForTests; } });
const index_js_1 = require("../../core/cjs/index.js");
const classify_js_1 = require("./classify.js");
const ece_js_1 = require("./ece.js");
const hosts_js_1 = require("./hosts.js");
const keys_js_1 = require("./keys.js");
const payload_js_1 = require("./payload.js");
const subscription_js_1 = require("./subscription.js");
const vapid_js_1 = require("./vapid.js");
const URGENCIES = ['very-low', 'low', 'normal', 'high'];
const SEAMS = new WeakMap();
/** TESTS ONLY. Not exported by `index.ts` and not an option: a production host cannot replace the resolver, the client or the endpoint rule. */
function webPushConnectorForTests(options, seam) {
    const own = { ...options };
    SEAMS.set(own, seam);
    return new WebPushConnector(own);
}
const INSTANCE_SHAPE = /^[A-Za-z0-9_.-]{1,64}$/;
const PROFILE_SHAPE = /^[a-z][a-z0-9_-]{0,31}$/;
const KEY_SHAPE = /^[A-Za-z0-9_.:-]{1,128}$/;
const CONTACT_SHAPE = /^(mailto:[^\s@:/]+@[^\s@:/]+\.[^\s@:/]+|https:\/\/[^\s/@]+(\/\S*)?)$/;
const MAX_TTL_SECONDS = 28 * 24 * 3600;
const MAX_TIMEOUT_MS = 60_000;
const RESPONSE_BYTES = 16 * 1024;
const USER_AGENT = 'vx-conversation-core-webpush/1';
function boundedInteger(name, value, fallback, min, max) {
    const chosen = value ?? fallback;
    if (!Number.isInteger(chosen) || chosen < min || chosen > max)
        throw new Error(`WebPushConnector: ${name} must be an integer from ${min} to ${max}`);
    return chosen;
}
function validateOptions(options) {
    if (!CONTACT_SHAPE.test(options.contact))
        throw new Error('WebPushConnector: contact must be a mailto: address or an https: URL');
    if (typeof options.defaultTitle !== 'string' || options.defaultTitle.trim() === '')
        throw new Error('WebPushConnector: defaultTitle is required');
    if (typeof options.vapid !== 'function' && (0, vapid_js_1.decodeVapidPublicKey)(options.vapid.publicKey) === null)
        throw new Error('WebPushConnector: vapid.publicKey must be a base64url uncompressed P-256 point');
    if (options.urgency !== undefined && !URGENCIES.includes(options.urgency))
        throw new Error('WebPushConnector: urgency must be very-low, low, normal or high');
    if (!(0, keys_js_1.isTopicKey)(options.topicKey))
        throw new Error('WebPushConnector: topicKey must be 32 bytes or more (webPushTopicKey(master))');
    if (options.appOrigin !== undefined && !isAppOrigin(options.appOrigin, options.allowLocalDevOrigin === true)) {
        throw new Error('WebPushConnector: appOrigin must be an https origin (https://host[:port])');
    }
}
/** An origin (no path, as the URL parser writes it) that is `https`; `http` only for localhost / 127.0.0.1 when `allowLocal` (development). */
function isAppOrigin(value, allowLocal) {
    try {
        const url = new URL(value);
        if (url.origin !== value)
            return false;
        return url.protocol === 'https:' || (allowLocal && url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1'));
    }
    catch {
        return false;
    }
}
const refused = (failure, code) => ({ ok: false, result: (0, index_js_1.failedResult)(failure, code) });
class WebPushConnector {
    channel = 'webpush';
    profile;
    instance;
    #vapid;
    #topicKey;
    #contact;
    #defaultTitle;
    #appOrigin;
    #hosts;
    #anyHost;
    #relaxed;
    #ttl;
    #urgency;
    #timeoutMs;
    #padBlock;
    #client;
    #redact;
    #tracer;
    #now;
    constructor(options) {
        validateOptions(options);
        this.instance = options.instance ?? 'default';
        if (!INSTANCE_SHAPE.test(this.instance))
            throw new Error('WebPushConnector: instance must match [A-Za-z0-9_.-], 64 characters at most');
        this.profile = options.profile ?? 'webpush';
        if (!PROFILE_SHAPE.test(this.profile))
            throw new Error('WebPushConnector: profile must be a profile id');
        const seam = SEAMS.get(options);
        this.#vapid = options.vapid;
        this.#topicKey = Uint8Array.from(options.topicKey);
        this.#contact = options.contact;
        this.#defaultTitle = options.defaultTitle;
        this.#appOrigin = options.appOrigin;
        this.#hosts = (0, hosts_js_1.pushHostPatterns)(options.pushHosts);
        this.#anyHost = options.allowAnyPublicPushHost === true;
        this.#relaxed = seam?.relaxedEndpoint === true;
        this.#ttl = boundedInteger('ttlSeconds', options.ttlSeconds, 86_400, 0, MAX_TTL_SECONDS);
        this.#urgency = options.urgency ?? 'normal';
        this.#timeoutMs = boundedInteger('timeoutMs', options.timeoutMs, 10_000, 1, MAX_TIMEOUT_MS);
        this.#padBlock = boundedInteger('padBlock', options.padBlock, 128, 1, 1024);
        this.#client = seam?.client ?? (0, index_js_1.guardedHttpClient)(seam?.guard ?? (0, index_js_1.defaultAddressGuard)(false));
        this.#redact = options.redactor ?? index_js_1.maskKnownSecrets;
        this.#tracer = options.tracer ?? new index_js_1.ConnectorTracer();
        this.#now = options.now ?? Date.now;
    }
    /** A push channel receives nothing: every call is refused (`NOT_SUPPORTED`), before any read. */
    verifyWebhook(_request) {
        return { ok: false, code: 'NOT_SUPPORTED' };
    }
    /** No inbound: an update (only reachable through a forged call to `parseUpdate`) yields no event. */
    parseUpdate(update, _context) {
        if (!(0, index_js_1.isVerified)(update))
            throw new Error('parseUpdate: unverified update');
        return [{ type: 'ignored', code: 'NO_INBOUND' }];
    }
    /** Never throws. `sent` carries the delivery key (no channel message exists to name). Traces carry codes and the service family, never the endpoint or a key. */
    async execute(request) {
        const started = this.#now();
        let service = 'none';
        let result;
        try {
            const outcome = await this.#deliver(request);
            result = outcome.result;
            service = outcome.service;
        }
        catch {
            result = (0, index_js_1.failedResult)('transient', 'WEBPUSH_FAILED');
        }
        this.#tracer.emit('conv.connector.webpush_sent', result.status === 'sent' ? 'info' : 'warn', {
            channel: this.channel, delivery: request.key, status: result.status, service, ms: Math.max(0, this.#now() - started), ...(result.code === undefined ? {} : { code: result.code }),
        });
        return { result, sent: result.status === 'sent' ? [request.key] : [] };
    }
    async #deliver(request) {
        const prepared = await this.#prepare(request);
        if (!prepared.ok)
            return { result: prepared.result, service: 'none' };
        const { url, headers, body } = prepared;
        const response = await this.#client.request({
            method: 'POST', url: url.href, headers, bodyBytes: body, timeoutMs: this.#timeoutMs, maxBodyBytes: RESPONSE_BYTES, sourceId: `${this.channel}:${this.instance}`, idempotent: false,
        });
        return { result: (0, classify_js_1.classifyPush)(response, this.#now()), service: (0, hosts_js_1.pushServiceOf)(url) };
    }
    /** Everything up to the wire: checks, notification, VAPID header, encrypted body. A refusal is a failed result that says why, in a fixed word. */
    async #prepare(request) {
        const { key, target, plan } = request;
        if (!KEY_SHAPE.test(key))
            return refused('permanent', 'KEY_INVALID');
        if (plan.markup !== 'plain')
            return refused('permanent', 'MARKUP_UNSUPPORTED');
        const subscription = (0, subscription_js_1.parseWebPushAddress)(target.address);
        if (subscription === null)
            return refused('permanent', 'SUBSCRIPTION_INVALID');
        const url = (0, hosts_js_1.allowedPushEndpoint)(subscription.endpoint, this.#hosts, this.#anyHost, { relaxed: this.#relaxed });
        if (url === null)
            return refused('permanent', 'ENDPOINT_NOT_ALLOWED');
        const notification = (0, payload_js_1.notificationOf)(plan, { tag: (0, keys_js_1.tagOf)(this.#topicKey, key), defaultTitle: this.#defaultTitle, appOrigin: this.#appOrigin });
        if (notification === undefined)
            return { ok: false, result: { status: 'skipped', code: 'NO_CONTENT' } };
        const plaintext = (0, payload_js_1.fitPayload)((0, payload_js_1.redactedNotification)(notification, this.#redact, this.#appOrigin), ece_js_1.MAX_PLAINTEXT_BYTES);
        if (plaintext === undefined)
            return refused('permanent', 'PAYLOAD_TOO_LARGE');
        let body;
        try {
            body = (0, ece_js_1.encryptWebPush)(plaintext, subscription, this.#padBlock);
        }
        catch (thrown) {
            return refused('permanent', thrown instanceof ece_js_1.EncryptionError ? thrown.code : 'ENCRYPTION_FAILED');
        }
        // The private key is read only now: a subscription or a payload that cannot be delivered never costs a secret read or a signature.
        const authorization = await this.#authorization(url);
        return authorization.ok ? { ok: true, url, body, headers: this.#headers(key, authorization.value) } : authorization;
    }
    #headers(key, authorization) {
        return {
            'content-type': 'application/octet-stream', 'content-encoding': 'aes128gcm', 'user-agent': USER_AGENT,
            ttl: String(this.#ttl), urgency: this.#urgency, topic: (0, keys_js_1.topicOf)(this.#topicKey, key), authorization,
        };
    }
    async #authorization(url) {
        let keys;
        try {
            keys = typeof this.#vapid === 'function' ? await this.#vapid() : this.#vapid;
        }
        catch {
            return refused('transient', 'VAPID_STORE_FAILED');
        }
        try {
            const subject = typeof keys.contact === 'string' && CONTACT_SHAPE.test(keys.contact) ? keys.contact : this.#contact;
            const value = (0, vapid_js_1.vapidAuthorization)(keys, { audience: url.origin, subject, nowSeconds: Math.floor(this.#now() / 1000) });
            return { ok: true, value };
        }
        catch (thrown) {
            return refused('permanent', thrown instanceof vapid_js_1.VapidError ? thrown.code : 'VAPID_KEY_INVALID');
        }
    }
}
Object.defineProperty(exports, "WebPushConnector", { enumerable: true, get: function () { return WebPushConnector; } });
