"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DiscordGatewayLine = exports.MAX_SERVER_CHARS = exports.MAX_SERVER_EVENTS = exports.MAX_RESUME_FAILURES = exports.YOUNG_SESSION_MS = exports.MIN_IDENTIFIES_LEFT = void 0;
const gatewayConnection_js_1 = require("./gatewayConnection.js");
const gatewayIntents_js_1 = require("./gatewayIntents.js");
const gatewaySession_js_1 = require("./gatewaySession.js");
const ids_js_1 = require("./ids.js");
const voice_js_1 = require("./voice.js");
/** Under this many Identify calls left for the day, the line stops asking (Discord resets the token at 0). */
exports.MIN_IDENTIFIES_LEFT = 50;
/** A session that ends sooner than this counts as dying young (the next Identify waits longer). */
exports.YOUNG_SESSION_MS = 60_000;
/** Resumes that never became ready, in a row, before the session is given up (with the host's backoff: about 5 minutes, longer than Discord keeps one). */
exports.MAX_RESUME_FAILURES = 6;
const IDENTIFY_SPACING_MS = 5_000;
const RECONNECT_BASE_MS = 5_000;
const RECONNECT_MAX_MS = 15 * 60_000;
const MAX_BUFFERED_EVENTS = 1_000;
const MAX_BUFFERED_CHARS = 4 * 1024 * 1024;
/** Of these, the most that may come from servers: a busy one never crowds out a direct message. */
exports.MAX_SERVER_EVENTS = 500;
/** And the most of their text, for the same reason. */
exports.MAX_SERVER_CHARS = MAX_BUFFERED_CHARS / 2;
const READ_EVENTS = new Set(['MESSAGE_CREATE', 'INTERACTION_CREATE']);
/** Close codes with no way back (topics/opcodes-and-status-codes: « Reconnect: false »). */
const FATAL_CLOSES = new Map([
    [4004, 'TOKEN_INVALID'], [4010, 'GATEWAY_REFUSED'], [4011, 'GATEWAY_REFUSED'], [4012, 'GATEWAY_REFUSED'], [4013, 'INTENT_REFUSED'], [4014, 'INTENT_REFUSED'],
]);
/** Close codes that end the session, not the bot: the next connection identifies. */
const SESSION_CLOSES = new Set([4003, 4007, 4009]);
const nodeSocket = (url) => new WebSocket(url);
const idOf = (value) => (typeof value === 'object' && value !== null ? value.id : undefined);
class DiscordGatewayLine {
    #o;
    #token;
    #intents;
    #voice;
    #waiters = new Set();
    #buffer = [];
    #chars = 0;
    #dropped = 0;
    #session;
    #connection = null;
    #connecting = null;
    #failure = null;
    #fatal = null;
    #readyAt = null;
    #young = 0;
    #resumeFailures = 0;
    #notBefore = 0;
    #identifyAt = 0;
    /** What the last drain handed over: the host may have done with only the first ones. */
    #handed = [];
    constructor(options) {
        const { token, ...rest } = options;
        this.#token = token;
        this.#o = rest;
        this.#intents = new gatewayIntents_js_1.SessionIntents(rest.api, rest.clock, rest.servers !== undefined, rest.servers?.onVoice !== undefined);
        this.#voice = this.#voiceOf(rest);
        this.#session = (0, gatewaySession_js_1.parsePosition)(options.position);
    }
    #voiceOf({ api, clock, servers }) {
        const onVoice = servers?.onVoice;
        if (onVoice === undefined)
            return null;
        return new voice_js_1.DiscordVoice({
            api, clock, onVoice,
            send: (request) => this.#readyAt !== null && this.#connection !== null && this.#connection.voiceState(request),
            onDropped: () => void (this.#dropped += 1),
        });
    }
    /** What a voice library joins a channel of `server` with; null when voice is not read, the line is over, or the id is not one. */
    voiceAdapter(server) {
        return this.#voice === null || this.#fatal !== null || !(0, ids_js_1.isSnowflake)(server) ? null : this.#voice.adapter(server);
    }
    /**
     * Where another process may resume without losing or repeating anything, when the host is done with the first `handled` events of the last drain
     * (default: all of them); null without a session. Still answers once the line is closed.
     */
    position(handled = this.#handed.length) {
        const session = this.#session;
        if (session === null)
            return null;
        const next = [...this.#handed.slice(Math.max(0, handled)), ...this.#buffer].find((event) => event.session === session.id);
        return (0, gatewaySession_js_1.formatPosition)(next === undefined ? session : { ...session, seq: Math.max(0, next.s - 1) });
    }
    /** Whether what people write in a server arrives with its text; null when servers are not read, or without a session yet. */
    readsContent() {
        return this.#o.servers === undefined || this.#session === null ? null : (0, gatewayIntents_js_1.covers)(this.#session.intents, gatewayIntents_js_1.CONTENT_INTENT);
    }
    /** At most `max` events, waiting up to `waitMs` for one; connects first when the line is down. Never throws. */
    async drain(options) {
        if (this.#buffer.length === 0) {
            await this.#renew();
            const failure = await this.#connect();
            if (failure !== null && this.#buffer.length === 0)
                return { ok: false, code: failure };
            if (this.#buffer.length === 0 && options.waitMs > 0)
                await this.#wait(options.waitMs);
        }
        if (this.#fatal === 'LINE_CLOSED')
            return { ok: false, code: 'LINE_CLOSED' };
        this.#handed = this.#buffer.splice(0, Math.max(1, options.max));
        this.#chars = this.#buffer.reduce((sum, event) => sum + event.size, 0);
        const dropped = this.#dropped;
        this.#dropped = 0;
        return { ok: true, events: this.#handed.map(({ t, d }) => ({ t, d })), dropped };
    }
    /** FINAL: the connection ended (its session stays resumable), nothing drained any more (`position()` stays before what was not: a later line gets it again), waiting drains released. */
    close() {
        // Before the connection goes: a host told that its voice is over may still ask to leave the channel.
        this.#voice?.destroyAdapters();
        this.#voice?.stop();
        const connection = this.#connection;
        this.#fatal = 'LINE_CLOSED';
        this.#connection = null;
        connection?.end({ why: 'local' });
        this.#wake();
    }
    /** Ends a session that no longer carries what the line wants, once a new one may be asked for: the next connection does. */
    async #renew() {
        const [session, connection] = [this.#session, this.#connection];
        if (session === null || connection === null || this.#readyAt === null)
            return;
        if (!(await this.#intents.outgrown(session.intents)) || typeof (await this.#mayIdentify()) === 'string')
            return;
        if (this.#buffer.length > 0 || connection !== this.#connection)
            return;
        this.#session = null;
        connection.end({ why: 'local' });
    }
    #connect() {
        if (this.#fatal !== null)
            return Promise.resolve(this.#fatal);
        if (this.#connecting !== null)
            return this.#connecting;
        if (this.#connection !== null)
            return Promise.resolve(null);
        this.#connecting = this.#open().finally(() => {
            this.#connecting = null;
        });
        return this.#connecting;
    }
    async #open() {
        if (this.#o.clock() < this.#notBefore)
            return 'RECONNECT_WAIT';
        const session = this.#session;
        const target = session === null ? await this.#mayIdentify() : { host: session.host };
        if (typeof target === 'string')
            return target;
        if (session !== null && this.#voice !== null && !(await this.#voice.knowBot()))
            return 'GATEWAY_UNREACHABLE';
        if (this.#fatal !== null)
            return this.#fatal;
        this.#failure = null;
        const connection = new gatewayConnection_js_1.GatewayConnection({
            socket: this.#o.socket ?? nodeSocket, url: (0, gatewaySession_js_1.gatewayAddress)(target.host), random: this.#o.random ?? Math.random,
            handshake: () => (session === null ? this.#identify() : { op: 6, d: { token: this.#token, session_id: session.id, seq: this.#session?.seq ?? session.seq } }),
            seq: () => this.#session?.seq ?? null,
            onDispatch: (event) => this.#onDispatch(event, connection),
            onUnreadable: () => void (this.#dropped += 1),
            onEnd: (end) => this.#onEnd(end, connection),
        });
        this.#connection = connection;
        return (await connection.open()) ? null : (this.#fatal ?? this.#failure ?? 'GATEWAY_UNREACHABLE');
    }
    /** Whether a new session may be asked for now, and where; else the word of why not. */
    async #mayIdentify() {
        if (this.#o.clock() < this.#identifyAt)
            return 'RECONNECT_WAIT';
        const allowed = await this.#o.api.gatewayBot();
        if (!allowed.ok)
            return allowed.kind === 'TOKEN_INVALID' ? 'TOKEN_INVALID' : 'GATEWAY_UNREACHABLE';
        const { url, session_start_limit: limit } = allowed.body;
        const remaining = typeof limit === 'object' && limit !== null ? limit.remaining : undefined;
        if (typeof remaining !== 'number' || !(remaining >= exports.MIN_IDENTIFIES_LEFT))
            return 'IDENTIFY_BUDGET';
        await this.#intents.choose();
        return { host: (0, gatewaySession_js_1.gatewayHostOf)(url) ?? (0, gatewaySession_js_1.gatewayHostOf)(gatewaySession_js_1.DEFAULT_GATEWAY_URL) ?? '' };
    }
    #identify() {
        // Not a resume: whatever was joined belonged to the session before.
        this.#voice?.destroyAdapters();
        this.#identifyAt = this.#o.clock() + IDENTIFY_SPACING_MS;
        return { op: 2, d: { token: this.#token, intents: this.#intents.asked, properties: { os: process.platform, browser: 'vx-conversation-core', device: 'vx-conversation-core' } } };
    }
    #onDispatch(event, connection) {
        if (connection !== this.#connection)
            return;
        if (event.t === 'READY')
            return this.#onReady(event, connection);
        if (this.#session !== null)
            this.#session = { ...this.#session, seq: Math.max(this.#session.seq, event.s) };
        this.#voice?.dispatch(event);
        if (event.t === 'RESUMED')
            return this.#started(connection);
        if (READ_EVENTS.has(event.t))
            return this.#keep(event);
        const change = this.#o.servers?.onChange === undefined ? null : (0, gatewayIntents_js_1.serverChangeOf)(event);
        if (change !== null)
            this.#o.servers?.onChange?.(change);
    }
    /** READY: the session to resume later. A token of ANOTHER application than the configured one stops the line: it would speak as someone else. */
    #onReady(event, connection) {
        if (idOf(event.d.application) !== this.#o.applicationId) {
            this.#fatal = 'OTHER_APP';
            this.#voice?.destroyAdapters();
            return connection.end({ why: 'local' });
        }
        const { session_id: id, resume_gateway_url: resume } = event.d;
        const host = (0, gatewaySession_js_1.gatewayHostOf)(resume) ?? (0, gatewaySession_js_1.gatewayHostOf)(gatewaySession_js_1.DEFAULT_GATEWAY_URL);
        this.#session = (0, gatewaySession_js_1.isSessionId)(id) && host !== null ? { id, seq: event.s, host, intents: this.#intents.asked } : null;
        this.#voice?.ready(event.d);
        this.#started(connection);
    }
    #started(connection) {
        this.#readyAt = this.#o.clock();
        this.#resumeFailures = 0;
        connection.markReady();
        this.#voice?.flush();
    }
    #keep(event) {
        if (this.#buffer.length >= MAX_BUFFERED_EVENTS || this.#chars + event.size > MAX_BUFFERED_CHARS || this.#crowded(event)) {
            this.#dropped += 1;
            return;
        }
        this.#buffer.push({ ...event, session: this.#session?.id ?? '' });
        this.#chars += event.size;
        this.#o.onEvent?.({ t: event.t, d: event.d });
        this.#wake();
    }
    #crowded(event) {
        if (event.d.guild_id === undefined)
            return false;
        const waiting = this.#buffer.filter(({ d }) => d.guild_id !== undefined);
        return waiting.length >= exports.MAX_SERVER_EVENTS || waiting.reduce((chars, { size }) => chars + size, event.size) > exports.MAX_SERVER_CHARS;
    }
    #onEnd(end, connection) {
        if (connection !== this.#connection)
            return;
        this.#connection = null;
        this.#age();
        this.#judge(end);
        this.#wake();
    }
    /** What the life of the connection that just ended says of the next one: a run of short lives waits longer each time, a session never reached is given up. */
    #age() {
        const readyAt = this.#readyAt;
        this.#readyAt = null;
        if (readyAt === null) {
            this.#resumeFailures += this.#session === null ? 0 : 1;
            if (this.#resumeFailures >= exports.MAX_RESUME_FAILURES)
                this.#session = null;
            return;
        }
        const now = this.#o.clock();
        this.#young = now - readyAt >= exports.YOUNG_SESSION_MS ? 0 : this.#young + 1;
        this.#notBefore = this.#young < 2 ? 0 : now + Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2 ** Math.min(this.#young - 2, 10));
    }
    /** What an end says of the session and of the bot: dropped, over for good, or simply to be resumed. */
    #judge(end) {
        if (end.why === 'invalid') {
            this.#failure = 'SESSION_INVALID';
            if (!end.resumable)
                this.#session = null;
            return;
        }
        if (end.why !== 'closed' || end.code === null)
            return;
        if (this.#intents.refusedBy(end.code)) {
            [this.#failure, this.#session] = ['CONTENT_REFUSED', null];
            return;
        }
        this.#fatal ??= FATAL_CLOSES.get(end.code) ?? null;
        if (this.#fatal !== null)
            this.#voice?.destroyAdapters();
        if (SESSION_CLOSES.has(end.code)) {
            this.#failure = 'SESSION_INVALID';
            this.#session = null;
        }
    }
    #wait(ms) {
        return new Promise((resolve) => {
            const done = () => {
                clearTimeout(timer);
                this.#waiters.delete(done);
                resolve();
            };
            const timer = setTimeout(done, ms);
            this.#waiters.add(done);
        });
    }
    #wake() {
        for (const wake of [...this.#waiters])
            wake();
    }
}
Object.defineProperty(exports, "DiscordGatewayLine", { enumerable: true, get: function () { return DiscordGatewayLine; } });
