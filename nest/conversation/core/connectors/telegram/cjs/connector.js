"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TelegramConnector = exports.MAX_QUEUED_PER_BOT = exports.SECRET_HEADER = void 0;
const index_js_1 = require("../../core/cjs/index.js");
const botApi_js_1 = require("./botApi.js");
const failures_js_1 = require("./failures.js");
const files_js_1 = require("./files.js");
const poller_js_1 = require("./poller.js");
const sender_js_1 = require("./sender.js");
const updates_js_1 = require("./updates.js");
/** The header Telegram puts the `secret_token` of `setWebhook` in (Bot API 6.1). */
exports.SECRET_HEADER = 'x-telegram-bot-api-secret-token';
/** Messages waiting for one bot: beyond, a delivery is refused (`QUEUE_FULL`, transient) rather than queued for ever. */
exports.MAX_QUEUED_PER_BOT = 20;
const SECRET_SHAPE = /^[A-Za-z0-9_-]{1,256}$/;
class TelegramConnector {
    channel = 'telegram';
    profile = 'telegram';
    instance;
    #webhookSecret;
    #api;
    #sender;
    #poller;
    #files;
    #queue = new index_js_1.SerialQueue(exports.MAX_QUEUED_PER_BOT);
    constructor(options) {
        if (options.webhookSecret !== undefined && !SECRET_SHAPE.test(options.webhookSecret))
            throw new Error('TelegramConnector: the webhook secret is 1-256 characters of [A-Za-z0-9_-]');
        this.#api = new botApi_js_1.BotApi(typeof options.token === 'string' ? options.token : ((0, index_js_1.revealSecret)(options.token) ?? ''), options.http);
        this.instance = this.#api.instance;
        this.#webhookSecret = options.webhookSecret;
        const redact = options.redactor ?? index_js_1.maskKnownSecrets;
        this.#files = new files_js_1.TelegramFiles(this.#api, { redact, ...(options.files === undefined ? {} : { files: options.files }), ...(options.maxUploadBytes === undefined ? {} : { maxUploadBytes: options.maxUploadBytes }) });
        this.#sender = new sender_js_1.TelegramSender(this.#api, redact, this.#files);
        this.#poller = new poller_js_1.Poller({ api: this.#api, channel: this.channel, offset: options.offset ?? null, ...(options.tracer === undefined ? {} : { tracer: options.tracer }) });
    }
    /** The offset of the last `getUpdates` (everything below is confirmed): persist it to resume after a restart. */
    get offset() {
        return this.#poller.offset;
    }
    /** Drops the offset kept here (see `Poller.resetOffset`): the next poll asks for whatever Telegram holds. Between two polls only. */
    resetOffset() {
        this.#poller.resetOffset();
    }
    pollHealth() {
        return this.#poller.health();
    }
    verifyWebhook(request) {
        if (this.#webhookSecret === undefined)
            return { ok: false, code: 'NOT_SUPPORTED' };
        if (request.method !== 'POST')
            return { ok: false, code: 'BAD_METHOD' };
        const given = (0, index_js_1.headerOf)(request, exports.SECRET_HEADER);
        if (given === undefined || given === '')
            return { ok: false, code: 'MISSING_SIGNATURE' };
        return (0, index_js_1.constantTimeEqual)(given, this.#webhookSecret) ? { ok: true } : { ok: false, code: 'BAD_SIGNATURE' };
    }
    poll() {
        return this.#poller.poll();
    }
    parseUpdate(update, context) {
        if (!(0, index_js_1.isVerified)(update))
            throw new Error('parseUpdate: unverified update');
        const site = { channel: this.channel, profile: this.profile, instance: this.instance };
        return (0, updates_js_1.parseTelegramBody)(update.body, update.via, site, context);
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
     * `Connector.acknowledge`: closes the progress bar of a pressed button (`origin.callbackQueryId` of the `press` update),
     * with an optional short notice. Not queued (Telegram wants the answer promptly) and bounded by its own 10 s HTTP deadline
     * (the host wraps it in `acknowledgePress` for a tighter one); a query that went stale is `failed/permanent/QUERY_EXPIRED`.
     */
    async acknowledge(origin, text) {
        try {
            return await this.#sender.answer(origin.callbackQueryId ?? '', text);
        }
        catch {
            return (0, index_js_1.failedResult)('transient', 'TELEGRAM_ERROR');
        }
    }
    /** `Connector.typing`: outside the bot's queue. Never throws. */
    async typing(target) {
        try {
            return await this.#sender.typing(target.address);
        }
        catch {
            return (0, index_js_1.failedResult)('transient', 'TELEGRAM_ERROR');
        }
    }
    /** `Connector.markSeen`: outside the queue of the messages, like `typing`. Never throws. */
    async markSeen(request) {
        try {
            return await this.#sender.markSeen(request);
        }
        catch {
            return (0, index_js_1.failedResult)('transient', 'TELEGRAM_ERROR');
        }
    }
    /**
     * `getMe`: the bot behind this connector's token (`id`, `@username`), to show and to link before a personal bot is registered.
     * Refused (`NOT_A_BOT`, `BOT_ID_MISMATCH`) when the answer is not this token's own bot; a bad token is `unauthorized/TOKEN_INVALID`.
     * Never throws; the token appears nowhere in the answer.
     */
    async getMe() {
        try {
            return await this.#files.getMe();
        }
        catch {
            return { ok: false, result: (0, index_js_1.failedResult)('transient', 'TELEGRAM_ERROR') };
        }
    }
    /**
     * The bytes of the file an update named (`ref` = `InboundEvent.input.ref`, a `file_id`): `getFile`, then one bounded download
     * (`maxBytes`, 20 MB at most, judged on the declared size, while reading and on the bytes) under a hard deadline. The URL (token
     * inside) is built and checked in `BotApi` and never leaves it; failures are fixed codes (`FILE_TOO_LARGE`, `FILE_GONE`, `TIMEOUT`…). Never throws.
     */
    fetchAttachment(ref, options) {
        return this.#files.fetchAttachment(ref, options);
    }
    /**
     * Sends one file to `target` (a photo, a document or a voice note: `options.as`), in this bot's queue, refused before any call when
     * it is empty or past the size cap. `sent` = the message id. Never throws.
     */
    sendFile(target, file, options) {
        return this.#queued(() => this.#files.sendFile(target, file, options));
    }
    /** Registers the webhook (`url` HTTPS) with this connector's secret token; polling and a webhook exclude each other. */
    setWebhook(url) {
        if (this.#webhookSecret === undefined)
            return Promise.resolve((0, index_js_1.failedResult)('permanent', 'NO_WEBHOOK_SECRET'));
        if (!/^https:\/\/[^\s]{1,500}$/.test(url))
            return Promise.resolve((0, index_js_1.failedResult)('permanent', 'BAD_WEBHOOK_URL'));
        const payload = { url, secret_token: this.#webhookSecret, max_connections: 1, allowed_updates: ['message', 'edited_message', 'callback_query'] };
        return this.#admin('setWebhook', payload);
    }
    deleteWebhook() {
        return this.#admin('deleteWebhook', { drop_pending_updates: false });
    }
    async #admin(method, payload) {
        const outcome = await this.#api.call(method, payload, { lane: 'admin' });
        return outcome.ok ? (0, index_js_1.sentResult)() : (0, failures_js_1.failureResult)(outcome);
    }
    /** Runs a send in the bot's queue; never throws (a bug is a transient failure the core relaunches). */
    async #queued(work) {
        try {
            const outcome = await this.#queue.run(work);
            return outcome === index_js_1.QUEUE_FULL ? { result: (0, index_js_1.failedResult)('transient', 'QUEUE_FULL'), sent: [] } : outcome;
        }
        catch {
            return { result: (0, index_js_1.failedResult)('transient', 'TELEGRAM_ERROR'), sent: [] };
        }
    }
}
Object.defineProperty(exports, "TelegramConnector", { enumerable: true, get: function () { return TelegramConnector; } });
