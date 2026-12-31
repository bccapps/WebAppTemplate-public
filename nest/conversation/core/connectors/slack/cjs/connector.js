"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SlackConnector = exports.SLACK_ACK = exports.MAX_QUEUED_PER_WORKSPACE = exports.TIMESTAMP_HEADER = exports.SIGNATURE_HEADER = void 0;
const index_js_1 = require("../../core/cjs/index.js");
const files_js_1 = require("./files.js");
const ids_js_1 = require("./ids.js");
const ingest_js_1 = require("./ingest.js");
const sender_js_1 = require("./sender.js");
const slackApi_js_1 = require("./slackApi.js");
const updates_js_1 = require("./updates.js");
/** The headers Slack signs a request with (`X-Slack-Signature`: `v0=<hex>`, `X-Slack-Request-Timestamp`: seconds). */
exports.SIGNATURE_HEADER = 'x-slack-signature';
exports.TIMESTAMP_HEADER = 'x-slack-request-timestamp';
/** Messages waiting for one workspace: beyond, a delivery is refused (`QUEUE_FULL`, transient) rather than queued for ever. */
exports.MAX_QUEUED_PER_WORKSPACE = 20;
/** The answer to a Slack call that needs none of its own: an empty `200`. */
exports.SLACK_ACK = Object.freeze({ status: 200 });
const SECRET_SHAPE = /^[A-Za-z0-9_-]{16,128}$/;
const APP_ID = /^A[A-Z0-9]{2,31}$/;
class SlackConnector {
    channel = 'slack';
    profile = 'slack';
    instance;
    #signingSecret;
    #appId;
    #clock;
    #sender;
    #api;
    #queue = new index_js_1.SerialQueue(exports.MAX_QUEUED_PER_WORKSPACE);
    constructor(options) {
        if (!(0, ids_js_1.isTeamId)(options.teamId))
            throw new Error('SlackConnector: the team id is a Slack workspace id (T…)');
        if (!SECRET_SHAPE.test(options.signingSecret))
            throw new Error('SlackConnector: the signing secret is 16-128 characters of [A-Za-z0-9_-]');
        if (options.appId !== undefined && !APP_ID.test(options.appId))
            throw new Error('SlackConnector: the app id is a Slack app id (A…)');
        this.instance = options.teamId;
        this.#signingSecret = options.signingSecret;
        this.#appId = options.appId;
        this.#clock = options.clock ?? Date.now;
        this.#api = new slackApi_js_1.SlackApi(options.token, this.instance, options.http);
        this.#sender = new sender_js_1.SlackSender(this.#api, options.redactor ?? index_js_1.maskKnownSecrets);
    }
    /**
     * Slack's request signing (v0): `X-Slack-Signature` = `v0=` + hex HMAC-SHA256(signing secret, `v0:` + `X-Slack-Request-Timestamp` +
     * `:` + the raw body bytes), compared in constant time BEFORE anything is read; only then is the timestamp judged (a signed
     * request more than 5 minutes off the host's clock is `STALE_TIMESTAMP`: a replay). Missing header → `MISSING_SIGNATURE`.
     */
    verifyWebhook(request) {
        if (request.method !== 'POST')
            return { ok: false, code: 'BAD_METHOD' };
        const signature = (0, index_js_1.headerOf)(request, exports.SIGNATURE_HEADER);
        const stamp = (0, index_js_1.headerOf)(request, exports.TIMESTAMP_HEADER);
        if (signature === undefined || signature === '' || stamp === undefined || stamp === '')
            return { ok: false, code: 'MISSING_SIGNATURE' };
        const message = Buffer.concat([Buffer.from(`v0:${stamp}:`, 'utf8'), request.rawBody]);
        if (!(0, index_js_1.verifyHmacSignature)({ secret: this.#signingSecret, message, signature, prefix: 'v0=' }))
            return { ok: false, code: 'BAD_SIGNATURE' };
        return (0, index_js_1.withinReplayWindow)(stamp, this.#clock()) ? { ok: true } : { ok: false, code: 'STALE_TIMESTAMP' };
    }
    /**
     * Reads a verified body on the route the host declared (`request.endpoint`, absent = `events`): JSON for the Events API, the decoded
     * form for interactivity (`payload=`) and slash commands. Only called after `verifyWebhook` accepted the raw bytes; throws (so
     * `NOT_JSON`) for a body of another shape than its route's or for an endpoint that is not one of the three.
     */
    decodeBody(rawBody, request) {
        const route = request.endpoint ?? 'events';
        if (!(0, ingest_js_1.isSlackRoute)(route))
            throw new Error('unknown route');
        return (0, ingest_js_1.decodeSlackBody)(rawBody, route);
    }
    /** Every update but the handshake (whose `response` is the challenge) is answered with an empty `200` (`SLACK_ACK`): Slack retries what it does not hear back within 3 s. */
    parseUpdate(update, context) {
        if (!(0, index_js_1.isVerified)(update))
            throw new Error('parseUpdate: unverified update');
        const site = { channel: this.channel, profile: this.profile, instance: this.instance, ...(this.#appId === undefined ? {} : { appId: this.#appId }) };
        return (0, updates_js_1.parseSlackBody)(update.body, site, context).map((parsed) => (parsed.type === 'handshake' ? parsed : { ...parsed, answer: exports.SLACK_ACK }));
    }
    execute(request) {
        return this.#queued(() => this.#sender.send(request));
    }
    edit(request) {
        return this.#queued(() => this.#sender.edit(request));
    }
    async delete(request) {
        return (await this.#queued(async () => ({ result: await this.#sender.remove(request), sent: [] }))).result;
    }
    /**
     * `Connector.acknowledge`: the acknowledgement Slack requires within 3 s is the HTTP 200 the HOST returns to the interactivity
     * request (before it runs the core): nothing to send, so no text → `skipped/ACK_IS_HTTP_200`. With a short notice → an ephemeral
     * message to the person who pressed (`origin.channel`, `origin.user`), bounded by its own 2 s deadline, outside the queue.
     */
    async acknowledge(origin, text) {
        try {
            return await this.#sender.acknowledge(origin, text);
        }
        catch {
            return (0, index_js_1.failedResult)('transient', 'SLACK_ERROR');
        }
    }
    /** `Connector.markSeen`: outside the queue of the messages, like `typing`. Never throws. */
    async markSeen(request) {
        try {
            return await this.#sender.markSeen(request);
        }
        catch {
            return (0, index_js_1.failedResult)('transient', 'SLACK_ERROR');
        }
    }
    /** `Connector.fetchAttachment`: the bytes of an audio clip or file a person sent (`files.ts`), outside the queue. Needs `files:read`. */
    fetchAttachment(ref, options) {
        return (0, files_js_1.fetchFile)(this.#api, ref, this.#clock, options);
    }
    /** Runs a send in the workspace's queue; never throws (a bug is a transient failure the core relaunches). */
    async #queued(work) {
        try {
            const outcome = await this.#queue.run(work);
            return outcome === index_js_1.QUEUE_FULL ? { result: (0, index_js_1.failedResult)('transient', 'QUEUE_FULL'), sent: [] } : outcome;
        }
        catch {
            return { result: (0, index_js_1.failedResult)('transient', 'SLACK_ERROR'), sent: [] };
        }
    }
}
Object.defineProperty(exports, "SlackConnector", { enumerable: true, get: function () { return SlackConnector; } });
