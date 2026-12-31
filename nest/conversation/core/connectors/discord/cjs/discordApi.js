"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DiscordApi = exports.DEFAULT_USER_AGENT = exports.USER_AGENT_SHAPE = exports.API_BASE = void 0;
Object.defineProperty(exports, "isBotToken", { enumerable: true, get: function () { return isBotToken; } });
Object.defineProperty(exports, "botUserIdOf", { enumerable: true, get: function () { return botUserIdOf; } });
Object.defineProperty(exports, "outcomeOf", { enumerable: true, get: function () { return outcomeOf; } });
const index_js_1 = require("../../core/cjs/index.js");
const ids_js_1 = require("./ids.js");
/** The one host the bot token is ever sent to (API v10). */
exports.API_BASE = 'https://discord.com/api/v10';
/** A bot token has three base64url parts (`<user id>.<timestamp>.<hmac>`); anything else never reaches a header. */
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{15,100}\.[A-Za-z0-9_-]{4,12}\.[A-Za-z0-9_-]{20,100}$/;
/** Discord asks bots for `DiscordBot ($url, $versionNumber)`; the host gives its own URL. */
exports.USER_AGENT_SHAPE = /^DiscordBot \(\S{1,200}, \S{1,40}\)(?: [\x21-\x7e ]{0,100})?$/;
exports.DEFAULT_USER_AGENT = 'DiscordBot (https://vx-conversation-core.invalid, 0.1.0)';
function isBotToken(token) {
    return typeof token === 'string' && TOKEN_SHAPE.test(token);
}
/** The bot's user id, which the first part of its token spells (base64url), or null when it does not: only a mention is judged by it, never a right. */
function botUserIdOf(token) {
    const id = Buffer.from(token.split('.')[0] ?? '', 'base64url').toString('latin1');
    return (0, ids_js_1.isSnowflake)(id) ? id : null;
}
/** The JSON `code`s of Discord's errors this connector tells apart (docs.discord.com topics/opcodes-and-status-codes, read 2026-11-29; 10065 2026-12-31). */
const CODE_KINDS = new Map([
    [10003, 'CHANNEL_NOT_FOUND'], [10004, 'SERVER_NOT_FOUND'], [30013, 'SERVER_FULL'], [10008, 'MESSAGE_GONE'], [10013, 'USER_NOT_FOUND'], [10015, 'INTERACTION_EXPIRED'],
    [10062, 'INTERACTION_EXPIRED'], [50001, 'MISSING_ACCESS'], [50005, 'MESSAGE_LOCKED'], [50006, 'NO_TEXT'],
    [50007, 'CANNOT_DM_USER'], [50278, 'CANNOT_DM_USER'], [50013, 'NO_PERMISSION'], [50027, 'INTERACTION_EXPIRED'], [50033, 'BAD_RECIPIENT'],
    [50035, 'BAD_PAYLOAD'], [10065, 'NOT_IN_VOICE'], [130000, 'UNAVAILABLE'],
]);
function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function parseObject(body) {
    try {
        const parsed = JSON.parse(body);
        if (Array.isArray(parsed))
            return { items: parsed };
        return isRecord(parsed) ? parsed : null;
    }
    catch {
        return null;
    }
}
/** The kind of a failed answer: the status first (429, 5xx, 401), then Discord's own `code`, then the status family. */
function kindOf(status, code, followup) {
    if (status === 429)
        return 'RATE_LIMITED';
    if (status >= 500)
        return 'UNAVAILABLE';
    if (status === 401)
        return followup ? 'INTERACTION_EXPIRED' : 'TOKEN_INVALID';
    const byCode = typeof code === 'number' ? CODE_KINDS.get(code) : undefined;
    if (byCode !== undefined)
        return byCode;
    if (status === 403)
        return 'FORBIDDEN';
    if (status === 404)
        return followup ? 'INTERACTION_EXPIRED' : 'NOT_FOUND';
    return status === 400 ? 'BAD_PAYLOAD' : 'OTHER';
}
function failureOf(response, followup) {
    const envelope = parseObject(response.body);
    const header = response.headers['retry-after'];
    const seconds = envelope?.retry_after;
    return {
        ok: false, status: response.status, kind: kindOf(response.status, envelope?.code, followup),
        ...(header === undefined ? {} : { retryAfterHeader: header }),
        ...(typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0 ? { retryAfterSeconds: seconds } : {}),
    };
}
/** The outcome of one HTTP answer: `ok: true` with the body, or the failure it was. Never throws. */
function outcomeOf(response, followup = false) {
    if (response.error !== undefined)
        return { ok: false, status: 0, kind: 'OTHER', transport: (0, index_js_1.isHttpErrorCode)(response.error) ? response.error : 'NETWORK' };
    if (response.status >= 200 && response.status < 300)
        return { ok: true, body: parseObject(response.body) ?? {} };
    return failureOf(response, followup);
}
/** The REST API of one bot. The token is private to the instance (not enumerable, not serialised, not in any error). */
class DiscordApi {
    #token;
    #http;
    #application;
    #userAgent;
    constructor(token, application, http, userAgent) {
        if (!isBotToken(token))
            throw new Error('DiscordConnector: the bot token does not have the Discord bot token shape');
        this.#token = token;
        this.#application = application;
        this.#userAgent = userAgent;
        this.#http = (0, index_js_1.safeHttpClient)(http);
    }
    createMessage(channel, payload) {
        return this.#call({ method: 'POST', path: `/channels/${channel}/messages`, payload, lane: 'send', idempotent: false, bot: true });
    }
    /** « The bot is typing » in a channel: Discord shows it for ten seconds, or until the bot's next message there. */
    typing(channel, timeoutMs) {
        return this.#call({ method: 'POST', path: `/channels/${channel}/typing`, lane: 'typing', idempotent: false, bot: true, timeoutMs });
    }
    /** The bot's own reaction on a message (204; the same one again changes nothing). `emoji`: a plain emoji. */
    react(channel, message, emoji, timeoutMs) {
        return this.#call({ method: 'PUT', path: `/channels/${channel}/messages/${message}/reactions/${encodeURIComponent(emoji)}/@me`, lane: 'seen', idempotent: true, bot: true, timeoutMs });
    }
    /** One message with files: the multipart body holds the payload (`payload_json`) and the files. */
    createMessageWithFiles(channel, multipart, timeoutMs) {
        return this.#call({ method: 'POST', path: `/channels/${channel}/messages`, multipart, lane: 'send', idempotent: false, bot: true, timeoutMs });
    }
    /** One message of a channel the bot is in (the fresh, signed addresses of its files are only there). */
    message(channel, message, timeoutMs) {
        return this.#call({ method: 'GET', path: `/channels/${channel}/messages/${message}`, lane: 'file', idempotent: true, bot: true, timeoutMs });
    }
    /**
     * Where to open the Gateway, and how many Identify calls are left today (`session_start_limit`). Asked once, never retried by the HTTP client: the poll has its
     * own backoff, and a client that slept a long `Retry-After` here would outlive the host's lease on the line.
     */
    gatewayBot() {
        return this.#call({ method: 'GET', path: '/gateway/bot', lane: 'gateway', idempotent: false, bot: true });
    }
    /** The application of the token (its `flags` say whether the text of the servers may be asked for). Never retried: a doubt costs less than a wait. */
    application() {
        return this.#call({ method: 'GET', path: '/applications/@me', lane: 'gateway', idempotent: false, bot: true });
    }
    /** The public `flags` of the token's own application; Discord takes the three « limited » intents and refuses any other change. */
    setApplicationFlags(flags) {
        return this.#call({ method: 'PATCH', path: '/applications/@me', payload: { flags }, lane: 'gateway', idempotent: true, bot: true });
    }
    /** The bot's own user (its id is not always the application's). */
    me() {
        return this.#call({ method: 'GET', path: '/users/@me', lane: 'servers', idempotent: true, bot: true });
    }
    /** The servers the bot is in, 200 at most a page, after `after`. */
    servers(after) {
        return this.#call({ method: 'GET', path: `/users/@me/guilds?limit=200${after === undefined ? '' : `&after=${after}`}`, lane: 'servers', idempotent: true, bot: true });
    }
    server(server) {
        return this.#call({ method: 'GET', path: `/guilds/${server}`, lane: 'servers', idempotent: true, bot: true });
    }
    /** The voice state of one person in a server (`NOT_IN_VOICE` when they have none). */
    voiceState(server, user) {
        return this.#call({ method: 'GET', path: `/guilds/${server}/voice-states/${user}`, lane: 'servers', idempotent: true, bot: true });
    }
    leaveServer(server) {
        return this.#call({ method: 'DELETE', path: `/users/@me/guilds/${server}`, lane: 'servers', idempotent: true, bot: true });
    }
    /** The channels of a server the bot can see. */
    salons(server) {
        return this.#call({ method: 'GET', path: `/guilds/${server}/channels`, lane: 'servers', idempotent: true, bot: true });
    }
    /** Not idempotent: a second identical call makes a second channel. */
    createSalon(server, payload) {
        return this.#call({ method: 'POST', path: `/guilds/${server}/channels`, payload, lane: 'servers', idempotent: false, bot: true });
    }
    updateSalon(salon, payload) {
        return this.#call({ method: 'PATCH', path: `/channels/${salon}`, payload, lane: 'servers', idempotent: false, bot: true });
    }
    /** The first answer of an interaction that came through the Gateway (no HTTP request to answer): no bot token, the interaction's own is in the path. */
    answerInteraction(interaction, interactionToken, payload, timeoutMs) {
        if (!(0, ids_js_1.isInteractionToken)(interactionToken) || !(0, ids_js_1.isSnowflake)(interaction))
            throw new Error('DiscordConnector: not an interaction');
        return this.#call({ method: 'POST', path: `/interactions/${interaction}/${interactionToken}/callback`, payload, lane: 'answer', idempotent: false, bot: false, timeoutMs }, true);
    }
    editMessage(channel, message, payload) {
        return this.#call({ method: 'PATCH', path: `/channels/${channel}/messages/${message}`, payload, lane: 'send', idempotent: true, bot: true });
    }
    deleteMessage(channel, message) {
        return this.#call({ method: 'DELETE', path: `/channels/${channel}/messages/${message}`, lane: 'send', idempotent: true, bot: true });
    }
    /** Opens (or returns the existing) direct message channel with a user. */
    openDm(userId) {
        return this.#call({ method: 'POST', path: '/users/@me/channels', payload: { recipient_id: userId }, lane: 'send', idempotent: true, bot: true });
    }
    /** A follow-up message of an interaction (`POST /webhooks/<application>/<interaction token>`): no bot token, its own deadline. */
    followup(interactionToken, payload, timeoutMs) {
        if (!(0, ids_js_1.isInteractionToken)(interactionToken) || !(0, ids_js_1.isSnowflake)(this.#application))
            throw new Error('DiscordConnector: not an interaction token');
        return this.#call({ method: 'POST', path: `/webhooks/${this.#application}/${interactionToken}`, payload, lane: 'answer', idempotent: false, bot: false, timeoutMs }, true);
    }
    async #call(call, followup = false) {
        const headers = { accept: 'application/json', 'user-agent': this.#userAgent };
        if (call.payload !== undefined)
            headers['content-type'] = 'application/json; charset=utf-8';
        if (call.multipart !== undefined)
            headers['content-type'] = `multipart/form-data; boundary=${call.multipart.boundary}`;
        if (call.bot)
            headers.authorization = `Bot ${this.#token}`;
        const response = await this.#http.request({
            method: call.method, url: `${exports.API_BASE}${call.path}`, headers,
            ...(call.payload === undefined ? {} : { body: JSON.stringify(call.payload) }),
            ...(call.multipart === undefined ? {} : { bodyBytes: call.multipart.bytes }),
            timeoutMs: call.timeoutMs ?? 15_000, sourceId: `discord:${this.#application}:${call.lane}`, idempotent: call.idempotent,
        });
        return outcomeOf(response, followup);
    }
}
Object.defineProperty(exports, "DiscordApi", { enumerable: true, get: function () { return DiscordApi; } });
