"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DiscordConnector = exports.REPLAY_WINDOW_MS = exports.MAX_QUEUED_PER_APPLICATION = exports.TIMESTAMP_HEADER = exports.SIGNATURE_HEADER = void 0;
const index_js_1 = require("../../core/cjs/index.js");
const answers_js_1 = require("./answers.js");
const discordApi_js_1 = require("./discordApi.js");
const files_js_1 = require("./files.js");
const gateway_js_1 = require("./gateway.js");
const ids_js_1 = require("./ids.js");
const messages_js_1 = require("./messages.js");
const poller_js_1 = require("./poller.js");
const sender_js_1 = require("./sender.js");
const servers_js_1 = require("./servers.js");
const updates_js_1 = require("./updates.js");
/** The headers Discord signs a request with: the signature (hex Ed25519) and the timestamp it was made at. */
exports.SIGNATURE_HEADER = 'x-signature-ed25519';
exports.TIMESTAMP_HEADER = 'x-signature-timestamp';
/** Messages waiting for one application: beyond, a delivery is refused (`QUEUE_FULL`, transient) rather than queued for ever. */
exports.MAX_QUEUED_PER_APPLICATION = 20;
/** Discord mandates no window; a signed request more than 5 minutes off the host's clock is a replay (the same as Slack). */
exports.REPLAY_WINDOW_MS = 300_000;
const PUBLIC_KEY_SHAPE = /^[0-9a-f]{64}$/i;
const MESSAGE_COMPONENT = 3;
/** « Received, the message stays as it is » (DEFERRED_UPDATE_MESSAGE), and how long its call may take. */
const DEFERRED_UPDATE = { type: 6 };
const PRESS_ANSWER_TIMEOUT_MS = 2_500;
class DiscordConnector {
    channel = 'discord';
    profile = 'discord';
    instance;
    /** The servers the bot is in and their channels. Never throws. */
    servers;
    #self;
    #readsServers;
    #publicKey;
    #clock;
    #sender;
    #files;
    #api;
    #line;
    #poller;
    #notices;
    #queue = new index_js_1.SerialQueue(exports.MAX_QUEUED_PER_APPLICATION);
    constructor(options) {
        if (!(0, ids_js_1.isSnowflake)(options.applicationId))
            throw new Error('DiscordConnector: the application id is a Discord snowflake');
        if (options.publicKey !== undefined && !PUBLIC_KEY_SHAPE.test(options.publicKey))
            throw new Error('DiscordConnector: the public key is 64 hexadecimal characters');
        const userAgent = options.userAgent ?? discordApi_js_1.DEFAULT_USER_AGENT;
        if (!discordApi_js_1.USER_AGENT_SHAPE.test(userAgent))
            throw new Error('DiscordConnector: the user agent is `DiscordBot (<url>, <version>)`');
        this.instance = options.applicationId;
        this.#publicKey = options.publicKey;
        this.#clock = options.clock ?? Date.now;
        this.#notices = options.notices;
        const redact = options.redactor ?? index_js_1.maskKnownSecrets;
        this.#api = new discordApi_js_1.DiscordApi(options.token, this.instance, options.http, userAgent);
        this.servers = new servers_js_1.DiscordServers(this.#api, redact, this.#clock);
        this.#self = [this.instance, (0, discordApi_js_1.botUserIdOf)(options.token)].filter((id) => id !== null);
        this.#readsServers = options.gateway?.servers !== undefined;
        this.#files = new files_js_1.DiscordFiles({ api: this.#api, http: options.http, sourceId: `discord:${this.instance}:file`, redact, clock: this.#clock, ...(options.files === undefined ? {} : { files: options.files }) });
        this.#sender = new sender_js_1.DiscordSender(this.#api, redact, this.instance, this.#clock, this.#files);
        this.#line = options.gateway === undefined ? undefined : this.#lineOf(options.token, options.gateway);
        this.#poller = this.#line === undefined ? undefined : new poller_js_1.DiscordPoller(this.#line, options.gateway?.pollWaitMs ?? poller_js_1.POLL_WAIT_MS, options.gateway?.tracer);
    }
    #lineOf(token, gateway) {
        const { position, socket, random, servers } = gateway;
        return new gateway_js_1.DiscordGatewayLine({
            token, applicationId: this.instance, api: this.#api, clock: this.#clock, onEvent: (event) => this.#onEvent(event),
            ...(position === undefined ? {} : { position }), ...(socket === undefined ? {} : { socket }), ...(random === undefined ? {} : { random }),
            ...(servers === undefined ? {} : { servers }),
        });
    }
    /** A pressed button is answered the moment it arrives (« received »); what it does comes with the poll. A failure changes nothing: Discord shows its own notice. */
    #onEvent({ t, d }) {
        if (t !== 'INTERACTION_CREATE' || d.type !== MESSAGE_COMPONENT || !(0, ids_js_1.isSnowflake)(d.id) || !(0, ids_js_1.isInteractionToken)(d.token))
            return;
        void this.#api.answerInteraction(d.id, d.token, DEFERRED_UPDATE, PRESS_ANSWER_TIMEOUT_MS).catch(() => undefined);
    }
    /** The next events of the Gateway, waiting for one up to `pollWaitMs`: called by `ingestPolled` only. */
    poll() {
        return this.#poller === undefined ? Promise.reject(new poller_js_1.DiscordPollError('GATEWAY_OFF')) : this.#poller.poll();
    }
    /** Poll state for a settings page: failures in a row, the fixed word of the last, the wait before the next poll. */
    pollHealth() {
        return this.#poller?.health() ?? { failures: 0, lastCode: null, nextDelayMs: poller_js_1.POLL_WAIT_MS };
    }
    /**
     * Where another process may resume once the host is done with the first `handled` updates of the last batch (a batch has one update per event, in order;
     * default: all of them). To store after EACH update handled: an update is then replayed only when its handling was cut. Opaque, not a secret; still
     * answers after `closeGateway`.
     */
    gatewayPosition(handled) {
        return this.#line?.position(handled) ?? null;
    }
    /** Whether what people write in the salons arrives with its text (« Message Content Intent »); null when they are not read, or before a session. */
    readsContent() {
        return this.#line?.readsContent() ?? null;
    }
    /** What a voice library (@discordjs/voice) joins a channel of `server` with; null without a line that reads voice (`servers.onVoice`), or for a bad id. */
    voiceAdapter(server) {
        return this.#line?.voiceAdapter(server) ?? null;
    }
    /** FINAL: ends the Gateway connection; Discord keeps the session a few minutes for the next one. */
    closeGateway() {
        this.#line?.close();
    }
    /** The bytes of a file a person sent (`InboundEvent.input.ref`), bounded in size and time. Never throws. */
    fetchAttachment(ref, options = {}) {
        return this.#files.fetch(ref, options);
    }
    /** `Connector.typing`: outside the application's queue (a message that waits its turn must not hold it back, nor the reverse). */
    async typing(target) {
        try {
            return await this.#sender.typing(target);
        }
        catch {
            return (0, index_js_1.failedResult)('transient', 'DISCORD_ERROR');
        }
    }
    /** `Connector.markSeen`: outside the queue of the messages, like `typing`. Never throws. */
    async markSeen(request) {
        try {
            return await this.#sender.markSeen(request);
        }
        catch {
            return (0, index_js_1.failedResult)('transient', 'DISCORD_ERROR');
        }
    }
    /** Files the host has in hand (a voice answer), sent in the application's queue. */
    sendFiles(target, files) {
        return this.#queued(() => this.#sender.sendFiles(target, files));
    }
    /**
     * Discord's request signing: `X-Signature-Ed25519` = hex Ed25519 signature of `X-Signature-Timestamp` + the raw body bytes,
     * checked against the application's public key BEFORE anything is read; only then is the timestamp judged (seconds; a signed
     * request more than 5 minutes off the host's clock is `STALE_TIMESTAMP`: a replay). Missing header → `MISSING_SIGNATURE`.
     * The host answers a refusal `401` (`refusalAnswer`): Discord checks that an endpoint does.
     */
    verifyWebhook(request) {
        if (request.method !== 'POST')
            return { ok: false, code: 'BAD_METHOD' };
        if (this.#publicKey === undefined)
            return { ok: false, code: 'BAD_SIGNATURE' };
        const signature = (0, index_js_1.headerOf)(request, exports.SIGNATURE_HEADER);
        const stamp = (0, index_js_1.headerOf)(request, exports.TIMESTAMP_HEADER);
        if (signature === undefined || signature === '' || stamp === undefined || stamp === '')
            return { ok: false, code: 'MISSING_SIGNATURE' };
        const message = Buffer.concat([Buffer.from(stamp, 'utf8'), request.rawBody]);
        if (!(0, index_js_1.verifyEd25519)(this.#publicKey, message, signature))
            return { ok: false, code: 'BAD_SIGNATURE' };
        return (0, index_js_1.withinReplayWindow)(stamp, this.#clock(), exports.REPLAY_WINDOW_MS) ? { ok: true } : { ok: false, code: 'STALE_TIMESTAMP' };
    }
    /** Each update carries the HTTP answer of its interaction (`answerOf`): the framework's `httpAnswerOf(updates)` is what the host returns. */
    parseUpdate(update, context) {
        if (!(0, index_js_1.isVerified)(update))
            throw new Error('parseUpdate: unverified update');
        const site = { channel: this.channel, profile: this.profile, instance: this.instance };
        // Only the connector's own poll makes a batch: a webhook body of that shape is read as an interaction (and ignored).
        if (update.via === 'poll')
            return (0, messages_js_1.isGatewayBatch)(update.body) ? (0, messages_js_1.parseGatewayBatch)(update.body, { ...site, servers: this.#readsServers, self: this.#self }, context) : [];
        const parsed = (0, updates_js_1.parseDiscordBody)(update.body, site, context);
        return parsed.map((one) => {
            const answer = (0, answers_js_1.answerOf)(one, this.#notices);
            return answer === undefined ? one : { ...one, answer };
        });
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
     * `Connector.acknowledge`: the acknowledgement Discord requires within 3 s is the HTTP answer the HOST returns to the
     * interaction request (`{"type":6}`, the update's `answer`): nothing to send, so no text → `skipped/ACK_IS_HTTP_RESPONSE`. With a
     * short notice → an ephemeral follow-up of the interaction (the press origin carries its token in its secret slot), bounded by its own 2 s
     * deadline, outside the queue.
     */
    async acknowledge(origin, text) {
        try {
            return await this.#sender.acknowledge(origin, text);
        }
        catch {
            return (0, index_js_1.failedResult)('transient', 'DISCORD_ERROR');
        }
    }
    /** Runs a send in the application's queue; never throws (a bug is a transient failure the core relaunches). */
    async #queued(work) {
        try {
            const outcome = await this.#queue.run(work);
            return outcome === index_js_1.QUEUE_FULL ? { result: (0, index_js_1.failedResult)('transient', 'QUEUE_FULL'), sent: [] } : outcome;
        }
        catch {
            return { result: (0, index_js_1.failedResult)('transient', 'DISCORD_ERROR'), sent: [] };
        }
    }
}
Object.defineProperty(exports, "DiscordConnector", { enumerable: true, get: function () { return DiscordConnector; } });
