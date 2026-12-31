"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DiscordVoice = exports.VOICE_SEND_WINDOW_MS = exports.MAX_PENDING_LEAVES = exports.MAX_VOICE_JOINS_PER_SERVER = exports.MAX_VOICE_JOINS = exports.MAX_VOICE_SENDS = exports.MAX_VOICE_PRESENCES = exports.MAX_VOICE_PER_SERVER = void 0;
Object.defineProperty(exports, "voiceStateRequest", { enumerable: true, get: function () { return voiceStateRequest; } });
const ids_js_1 = require("./ids.js");
/** Presences kept of one server, and of them all: beyond, somebody who comes in is not told, and counted. */
exports.MAX_VOICE_PER_SERVER = 200;
exports.MAX_VOICE_PRESENCES = 5_000;
/**
 * Voice state updates sent within `VOICE_SEND_WINDOW_MS`, joins and leaves together: Discord closes a connection that sends more than 120 frames a minute, and the 20 left
 * are for the heartbeats (about 2 a minute) and the handshake.
 */
exports.MAX_VOICE_SENDS = 100;
/** Of these, the most that are joins (leaves keep 40 at least), and the most joins of one server (one alone never takes the budget). */
exports.MAX_VOICE_JOINS = 60;
exports.MAX_VOICE_JOINS_PER_SERVER = 10;
/** Leaves kept to be sent later: beyond, the oldest is forgotten, and counted. */
exports.MAX_PENDING_LEAVES = 1_000;
exports.VOICE_SEND_WINDOW_MS = 60_000;
const OP_VOICE_STATE = 4;
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const listOf = (value) => (Array.isArray(value) ? value.filter(isRecord) : []);
const isChannel = (value) => value === null || (0, ids_js_1.isSnowflake)(value);
const isFlag = (value) => value === undefined || typeof value === 'boolean';
/** A listener that fails never takes the line down, and what it threw (it may quote a payload) is not repeated. */
function quietly(work) {
    try {
        work();
    }
    catch {
        // Nothing to say: the payload may hold the voice token.
    }
}
/** The op 4 of `server` that `payload` asks for, rebuilt field by field; null for anything else. */
function voiceStateRequest(payload, server) {
    if (!isRecord(payload) || payload.op !== OP_VOICE_STATE || !isRecord(payload.d))
        return null;
    const { guild_id: guild, channel_id: channel, self_mute: mute, self_deaf: deaf } = payload.d;
    if (guild !== server || !isChannel(channel) || !isFlag(mute) || !isFlag(deaf))
        return null;
    return { guild_id: server, channel_id: channel, self_mute: mute ?? false, self_deaf: deaf ?? false };
}
class DiscordVoice {
    #o;
    /** Server → user → the channel they were last told in. */
    #present = new Map();
    #adapters = new Map();
    #kept = 0;
    #sends = [];
    /** Servers whose leave is still to be sent. */
    #leaves = new Set();
    #retry = null;
    /** The bot's own user id: what Discord says of it is for the adapters, never a person. */
    #bot = null;
    constructor(options) {
        this.#o = options;
    }
    /** Before a resume (which brings no READY): the bot's id is asked once; false when Discord did not say, and no voice state may be read yet. */
    async knowBot() {
        if (this.#bot !== null)
            return true;
        const answer = await this.#o.api.me();
        if (answer.ok && (0, ids_js_1.isSnowflake)(answer.body.id))
            this.#bot = answer.body.id;
        return this.#bot !== null;
    }
    /** READY, a NEW session: the bot is in no channel (no leave is owed), its id, and nobody stays present in a server the bot is no longer in (the others are told again by their `GUILD_CREATE`). */
    ready(d) {
        this.#leaves.clear();
        const id = isRecord(d.user) ? d.user.id : undefined;
        if ((0, ids_js_1.isSnowflake)(id))
            this.#bot = id;
        if (!Array.isArray(d.guilds))
            return;
        const servers = new Set(listOf(d.guilds).map((guild) => guild.id));
        for (const server of [...this.#present.keys()]) {
            if (!servers.has(server))
                this.#emptied(server);
        }
    }
    dispatch({ t, d }) {
        if (t === 'VOICE_STATE_UPDATE')
            return this.#state(d);
        if (t === 'VOICE_SERVER_UPDATE')
            return this.#server(d);
        if (t === 'GUILD_CREATE')
            return this.#arrived(d);
        if (t === 'GUILD_DELETE' && (0, ids_js_1.isSnowflake)(d.id))
            this.#emptied(d.id);
    }
    /** One adapter a server: a new one destroys the former. */
    adapter(server) {
        return (methods) => {
            const former = this.#adapters.get(server);
            this.#adapters.set(server, methods);
            if (former !== undefined && former !== methods)
                quietly(() => former.destroy());
            return {
                sendPayload: (payload) => this.#adapters.get(server) === methods && this.#send(voiceStateRequest(payload, server)),
                destroy: () => {
                    if (this.#adapters.get(server) === methods)
                        this.#adapters.delete(server);
                },
            };
        };
    }
    /** The session is replaced or the line closed: what the adapters joined through it is over. */
    destroyAdapters() {
        const adapters = [...this.#adapters.values()];
        for (const methods of adapters)
            quietly(() => methods.destroy());
        this.#adapters.clear();
    }
    /** The line is ready (again): the leaves still owed go, as many as the window allows, the others when it opens. */
    flush() {
        for (const server of [...this.#leaves]) {
            if (!this.#transmit({ guild_id: server, channel_id: null, self_mute: false, self_deaf: false }))
                break;
            this.#leaves.delete(server);
        }
        this.#later();
    }
    /** FINAL: the line is closed. */
    stop() {
        if (this.#retry !== null)
            clearTimeout(this.#retry);
        this.#retry = null;
        this.#leaves.clear();
    }
    /** False when it did not leave now; a leave is then owed. */
    #send(request) {
        if (request === null)
            return false;
        const { guild_id: server, channel_id: channel } = request;
        if (channel !== null && !this.#mayJoin(server))
            return false;
        if (this.#transmit(request)) {
            // Out, or in again: nothing is owed to this server any more.
            this.#leaves.delete(server);
            return true;
        }
        if (channel === null)
            this.#owe(server);
        return false;
    }
    #mayJoin(server) {
        const joins = this.#recent().filter((sent) => sent.join);
        return joins.length < exports.MAX_VOICE_JOINS && joins.filter((sent) => sent.server === server).length < exports.MAX_VOICE_JOINS_PER_SERVER;
    }
    #transmit(request) {
        if (this.#recent().length >= exports.MAX_VOICE_SENDS || !this.#o.send(request))
            return false;
        this.#sends.push({ at: this.#o.clock(), server: request.guild_id, join: request.channel_id !== null });
        return true;
    }
    #recent() {
        const now = this.#o.clock();
        this.#sends = this.#sends.filter(({ at }) => now - at < exports.VOICE_SEND_WINDOW_MS);
        return this.#sends;
    }
    #owe(server) {
        const [oldest] = this.#leaves;
        if (!this.#leaves.has(server) && this.#leaves.size >= exports.MAX_PENDING_LEAVES && oldest !== undefined) {
            this.#leaves.delete(oldest);
            this.#o.onDropped();
        }
        this.#leaves.add(server);
        this.#later();
    }
    /** A full window is waited out; a line that is down calls `flush` itself once ready. */
    #later() {
        const [first] = this.#recent();
        if (this.#retry !== null || this.#leaves.size === 0 || first === undefined || this.#sends.length < exports.MAX_VOICE_SENDS)
            return;
        this.#retry = setTimeout(() => {
            this.#retry = null;
            this.flush();
        }, first.at + exports.VOICE_SEND_WINDOW_MS - this.#o.clock());
        this.#retry.unref();
    }
    #state(d) {
        const { guild_id: server, user_id: user, channel_id: channel } = d;
        if (this.#bot === null || !(0, ids_js_1.isSnowflake)(server) || !(0, ids_js_1.isSnowflake)(user) || !isChannel(channel))
            return;
        if (user !== this.#bot)
            return this.#seen(server, user, channel);
        const methods = this.#adapters.get(server);
        if (methods !== undefined)
            quietly(() => methods.onVoiceStateUpdate(d));
    }
    #server(d) {
        const methods = typeof d.guild_id === 'string' ? this.#adapters.get(d.guild_id) : undefined;
        if (methods !== undefined)
            quietly(() => methods.onVoiceServerUpdate(d));
    }
    /** `GUILD_CREATE` lists everyone in voice now (entries without `guild_id`): whoever was told present and is not listed has left. */
    #arrived(d) {
        const server = d.id;
        if (this.#bot === null || !(0, ids_js_1.isSnowflake)(server) || !Array.isArray(d.voice_states))
            return;
        const there = new Map();
        for (const { user_id: user, channel_id: channel } of listOf(d.voice_states)) {
            if ((0, ids_js_1.isSnowflake)(user) && user !== this.#bot && (0, ids_js_1.isSnowflake)(channel))
                there.set(user, channel);
        }
        for (const user of [...(this.#present.get(server)?.keys() ?? [])]) {
            if (!there.has(user))
                this.#seen(server, user, null);
        }
        for (const [user, channel] of there)
            this.#seen(server, user, channel);
    }
    #emptied(server) {
        for (const user of [...(this.#present.get(server)?.keys() ?? [])])
            this.#seen(server, user, null);
    }
    /** Told when it changed. A departure is told even of somebody unknown: a line that resumed never saw them come. */
    #seen(server, user, channel) {
        const users = this.#present.get(server) ?? new Map();
        const before = users.get(user);
        if (channel === null)
            this.#forget(server, users, user);
        else if (before === channel)
            return;
        else if (before === undefined && (users.size >= exports.MAX_VOICE_PER_SERVER || this.#kept >= exports.MAX_VOICE_PRESENCES))
            return this.#o.onDropped();
        else {
            this.#present.set(server, users.set(user, channel));
            if (before === undefined)
                this.#kept += 1;
        }
        quietly(() => this.#o.onVoice({ server, user, channel }));
    }
    #forget(server, users, user) {
        if (users.delete(user))
            this.#kept -= 1;
        if (users.size === 0)
            this.#present.delete(server);
    }
}
Object.defineProperty(exports, "DiscordVoice", { enumerable: true, get: function () { return DiscordVoice; } });
