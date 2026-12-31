"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.WhatsAppConnector = exports.DEFAULT_MAX_MESSAGE_AGE_MS = exports.MAX_QUEUED_PER_NUMBER = exports.SIGNATURE_HEADER = void 0;
const index_js_1 = require("../../core/cjs/index.js");
const api_js_1 = require("./api.js");
const files_js_1 = require("./files.js");
const ids_js_1 = require("./ids.js");
const sender_js_1 = require("./sender.js");
const updates_js_1 = require("./updates.js");
const window_js_1 = require("./window.js");
/** The header Meta signs a notification with: `sha256=` + hex HMAC-SHA256(app secret, the raw body bytes). */
exports.SIGNATURE_HEADER = 'x-hub-signature-256';
/** Messages waiting for one number: beyond, a delivery is refused (`QUEUE_FULL`, transient) rather than queued for ever. */
exports.MAX_QUEUED_PER_NUMBER = 50;
/** Default age beyond which a message (its own signed `timestamp`) is refused as a replay: 48 h (Meta's retry duration is to be confirmed: 36 h or up to 7 days). */
exports.DEFAULT_MAX_MESSAGE_AGE_MS = 48 * 3_600_000;
const SECRET_SHAPE = /^[A-Za-z0-9_-]{16,128}$/;
const VERIFY_TOKEN_SHAPE = /^[A-Za-z0-9_.~-]{16,128}$/;
const CHALLENGE = /^[A-Za-z0-9_.~-]{1,512}$/;
/** What `decodeBody` makes of a `GET` handshake: a private class, so no JSON body (a POST is parsed from JSON) can ever be mistaken for it. */
class Verification {
    challenge;
    constructor(challenge) {
        this.challenge = challenge;
    }
}
class WhatsAppConnector {
    channel = 'whatsapp';
    profile = 'whatsapp';
    instance;
    #appSecret;
    #verifyToken;
    #maxAgeMs;
    #sender;
    #api;
    #queue = new index_js_1.SerialQueue(exports.MAX_QUEUED_PER_NUMBER);
    constructor(options) {
        if (!(0, ids_js_1.isPhoneNumberId)(options.phoneNumberId))
            throw new Error('WhatsAppConnector: the phone number id is the digits of a WhatsApp phone_number_id');
        if (!SECRET_SHAPE.test(options.appSecret))
            throw new Error('WhatsAppConnector: the app secret is 16-128 characters of [A-Za-z0-9_-]');
        if (!VERIFY_TOKEN_SHAPE.test(options.verifyToken))
            throw new Error('WhatsAppConnector: the verify token is 16-128 characters of [A-Za-z0-9_.~-]');
        if (options.verifyToken === options.appSecret)
            throw new Error('WhatsAppConnector: the verify token must differ from the app secret');
        if (!(0, api_js_1.isApiVersion)(options.apiVersion))
            throw new Error('WhatsAppConnector: the API version has the form v23.0');
        if (!(0, window_js_1.isWindowPort)(options.window))
            throw new Error('WhatsAppConnector: the window option is required: an object with lastInboundAt(address)');
        this.instance = options.phoneNumberId;
        this.#appSecret = options.appSecret;
        this.#verifyToken = options.verifyToken;
        this.#maxAgeMs = options.maxMessageAgeMs ?? exports.DEFAULT_MAX_MESSAGE_AGE_MS;
        const clock = options.clock ?? Date.now;
        const api = new api_js_1.WhatsAppApi(options.accessToken, this.instance, options.apiVersion, options.http, clock);
        this.#api = api;
        this.#sender = new sender_js_1.WhatsAppSender(api, this.instance, options.redactor ?? index_js_1.maskKnownSecrets, options.window, clock);
    }
    /**
     * Meta's request signing: `X-Hub-Signature-256` = `sha256=` + hex HMAC-SHA256(app secret, the raw body bytes), compared in
     * constant time BEFORE anything is read. Meta signs no timestamp, so there is no age to judge here: replays are the job of the
     * message's own signed `timestamp` and of the core's dedupe on the stable `updateRef`. Missing header →
     * `MISSING_SIGNATURE`; anything but POST or the handshake GET → `BAD_METHOD`. A `GET` is Meta's verification handshake (N0c: the
     * query string is `WebhookRequest.query`): accepted only when `hub.mode` is `subscribe` and `hub.verify_token` is ours (constant
     * time; absent → `MISSING_SIGNATURE`, wrong → `BAD_SIGNATURE`) and the challenge has its plain shape (else `NOT_JSON`).
     */
    verifyWebhook(request) {
        if (request.method === 'GET')
            return this.#verifyHandshake(request.query);
        if (request.method !== 'POST')
            return { ok: false, code: 'BAD_METHOD' };
        const signature = (0, index_js_1.headerOf)(request, exports.SIGNATURE_HEADER);
        if (signature === undefined || signature === '')
            return { ok: false, code: 'MISSING_SIGNATURE' };
        return (0, index_js_1.verifyHmacSignature)({ secret: this.#appSecret, message: request.rawBody, signature, prefix: 'sha256=' }) ? { ok: true } : { ok: false, code: 'BAD_SIGNATURE' };
    }
    /**
     * The webhook verification handshake (`GET` with `hub.mode`, `hub.verify_token`, `hub.challenge` in the query string): the
     * challenge is echoed only when the mode is `subscribe` and the verify token equals ours (constant time). Since N0c the host
     * can also pass the `GET` to `ingestWebhook` (`WebhookRequest.query`) and answer `httpAnswerOf(updates)`: both ways give the same
     * verdict. Here the host passes the decoded query (first value of each key), answers 200 `text/plain` with `response` for a
     * `handshake`, and 403 for an `ignored`. Unsigned: rate-limit it.
     */
    answerVerification(query) {
        const read = this.#readChallenge(query);
        return 'challenge' in read ? { type: 'handshake', response: read.challenge, contentType: 'text/plain' } : { type: 'ignored', code: read.code };
    }
    #readChallenge(query) {
        const tokenOk = (0, index_js_1.constantTimeEqual)(query?.['hub.verify_token'], this.#verifyToken);
        if (!tokenOk || query?.['hub.mode'] !== 'subscribe')
            return { code: 'BAD_VERIFY_TOKEN' };
        const challenge = query['hub.challenge'];
        return typeof challenge === 'string' && CHALLENGE.test(challenge) ? { challenge } : { code: 'BAD_CHALLENGE' };
    }
    #verifyHandshake(query) {
        const read = this.#readChallenge(query);
        if ('challenge' in read)
            return { ok: true };
        if (read.code === 'BAD_CHALLENGE')
            return { ok: false, code: 'NOT_JSON' };
        return { ok: false, code: query?.['hub.verify_token'] === undefined ? 'MISSING_SIGNATURE' : 'BAD_SIGNATURE' };
    }
    /** A verified `GET` handshake becomes a private `Verification` (its challenge re-checked); a `POST` body is JSON, as by default. */
    decodeBody(rawBody, request) {
        if (request.method !== 'GET')
            return (0, index_js_1.decodeJsonBody)(rawBody);
        const read = this.#readChallenge(request.query);
        if (!('challenge' in read))
            throw new Error('not a verification');
        return new Verification(read.challenge);
    }
    parseUpdate(update, context) {
        if (!(0, index_js_1.isVerified)(update))
            throw new Error('parseUpdate: unverified update');
        if (update.body instanceof Verification)
            return [{ type: 'handshake', response: update.body.challenge, contentType: 'text/plain' }];
        return (0, updates_js_1.parseWhatsAppBody)(update.body, { channel: this.channel, profile: this.profile, instance: this.instance, maxAgeMs: this.#maxAgeMs }, context);
    }
    execute(request) {
        return this.#queued(() => this.#sender.send(request));
    }
    /**
     * Sends a pre-approved template: what the host does when a delivery answered `failed/permanent/OUTSIDE_WINDOW`. The template
     * (name, language) must be approved in Meta Business Manager; `params` are its body variables in order (masked, one line each).
     * Never throws; `ExecuteOutcome.sent` holds the `wamid`. Not checked against the window, and billed by Meta.
     */
    sendTemplate(request) {
        return this.#queued(() => this.#sender.sendTemplate(request));
    }
    /** `Connector.acknowledge`: WhatsApp needs none; with a short notice, a text message to the person who pressed (outside the queue, 2 s). */
    async acknowledge(origin, text) {
        try {
            return await this.#sender.acknowledge(origin, text);
        }
        catch {
            return (0, index_js_1.failedResult)('transient', 'WHATSAPP_ERROR');
        }
    }
    /** `Connector.fetchAttachment`: the bytes of a voice message or audio file a person sent (`files.ts`), outside the queue. */
    fetchAttachment(ref, options) {
        return (0, files_js_1.fetchMedia)(this.#api, ref, options);
    }
    /** Runs a send in the number's queue; never throws (a bug is a transient failure the core relaunches). */
    async #queued(work) {
        try {
            const outcome = await this.#queue.run(work);
            return outcome === index_js_1.QUEUE_FULL ? { result: (0, index_js_1.failedResult)('transient', 'QUEUE_FULL'), sent: [] } : outcome;
        }
        catch {
            return { result: (0, index_js_1.failedResult)('transient', 'WHATSAPP_ERROR'), sent: [] };
        }
    }
}
Object.defineProperty(exports, "WhatsAppConnector", { enumerable: true, get: function () { return WhatsAppConnector; } });
