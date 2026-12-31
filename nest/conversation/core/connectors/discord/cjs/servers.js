"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DiscordServers = exports.MAX_SALON_TOPIC = exports.MAX_SALON_NAME = exports.MAX_SALONS_PER_CATEGORY = exports.SERVER_PERMISSIONS = exports.VOICE_ACCESS = exports.SALON_ACCESS = void 0;
Object.defineProperty(exports, "salonNameOf", { enumerable: true, get: function () { return salonNameOf; } });
Object.defineProperty(exports, "voiceNameOf", { enumerable: true, get: function () { return voiceNameOf; } });
const index_js_1 = require("../../core/cjs/index.js");
const failures_js_1 = require("./failures.js");
const ids_js_1 = require("./ids.js");
const md_js_1 = require("./md.js");
const VIEW_CHANNEL = 1 << 10;
const MANAGE_CHANNELS = 1 << 4;
/** What the bot may do in a salon: view, send, embed, attach, read back. */
exports.SALON_ACCESS = VIEW_CHANNEL | (1 << 11) | (1 << 14) | (1 << 15) | (1 << 16);
const CONNECT = 1 << 20;
const SPEAK = 1 << 21;
/** What the bot may do in a voice channel: view, join, speak. */
exports.VOICE_ACCESS = VIEW_CHANNEL | CONNECT | SPEAK;
/** The permissions to ask for in the invitation of a bot that opens salons: the above and `MANAGE_CHANNELS`, never `MANAGE_ROLES` nor `ADMINISTRATOR`. */
exports.SERVER_PERMISSIONS = exports.SALON_ACCESS | exports.VOICE_ACCESS | MANAGE_CHANNELS;
/** Channels a category holds at most. */
exports.MAX_SALONS_PER_CATEGORY = 50;
exports.MAX_SALON_NAME = 100;
exports.MAX_SALON_TOPIC = 1_024;
const MAX_QUEUED = 50;
const MAX_PAGES = 5;
const PAGE = 200;
const TYPE_TEXT = 0;
const TYPE_VOICE = 2;
const TYPE_CATEGORY = 4;
const OVERWRITE_ROLE = 0;
const OVERWRITE_MEMBER = 1;
/** What Discord drops from the name of a text channel (ASCII punctuation but `-` and `_`). */
const NAME_DROPPED = /[!-,./:-@[-^`{-~]+/g;
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const labelOf = (value) => (typeof value === 'string' ? (0, md_js_1.boundCodePoints)((0, md_js_1.cleanInbound)(value), exports.MAX_SALON_NAME) : '');
const refused = (code) => ({ ok: false, code });
/** A name as Discord keeps it for a text channel: lower case, words joined by `-`, no punctuation, 100 characters at most; `fallback` when nothing is left. */
function salonNameOf(label, fallback = 'salon') {
    const name = (0, md_js_1.cleanInbound)(label).toLowerCase().replace(NAME_DROPPED, ' ').trim().replace(/[\s-]+/g, '-').replace(/^-+|-+$/g, '');
    return (0, md_js_1.boundCodePoints)(name, exports.MAX_SALON_NAME).replace(/[…-]+$/, '') || fallback;
}
/** The name of a voice channel, which keeps its case and spaces: one line, 100 characters at most; `fallback` when nothing is left. */
function voiceNameOf(label, fallback = 'voice') {
    return (0, md_js_1.boundCodePoints)((0, md_js_1.cleanInbound)(label).replace(/\s+/g, ' ').trim(), exports.MAX_SALON_NAME) || fallback;
}
const TYPES = { text: TYPE_TEXT, voice: TYPE_VOICE, category: TYPE_CATEGORY };
const kindOf = (type) => (type === TYPE_TEXT ? 'text' : type === TYPE_VOICE ? 'voice' : type === TYPE_CATEGORY ? 'category' : 'other');
function salonOf(raw) {
    if (!isRecord(raw) || !(0, ids_js_1.isSnowflake)(raw.id))
        return null;
    return { id: raw.id, name: labelOf(raw.name), kind: kindOf(raw.type), parentId: (0, ids_js_1.isSnowflake)(raw.parent_id) ? raw.parent_id : null };
}
class DiscordServers {
    #api;
    #redact;
    #clock;
    #queue = new index_js_1.SerialQueue(MAX_QUEUED);
    #bot = null;
    constructor(api, redact, clock) {
        this.#api = api;
        this.#redact = redact;
        this.#clock = clock;
    }
    /** The servers the bot is in, by id (1000 at most). */
    list() {
        return this.#queued(async () => {
            const found = [];
            for (let page = 0; page < MAX_PAGES; page += 1) {
                const answer = await this.#api.servers(found.at(-1));
                if (!answer.ok)
                    return this.#failed(answer);
                const items = Array.isArray(answer.body.items) ? answer.body.items : [];
                found.push(...items.flatMap((item) => (isRecord(item) && (0, ids_js_1.isSnowflake)(item.id) ? [item.id] : [])));
                if (items.length < PAGE)
                    break;
            }
            return { ok: true, value: found };
        });
    }
    /** A server and the user who owns it now. */
    get(server) {
        return this.#on([server], async () => {
            const answer = await this.#api.server(server);
            if (!answer.ok)
                return this.#failed(answer);
            const { id, owner_id: ownerId, name } = answer.body;
            return id === server && (0, ids_js_1.isSnowflake)(ownerId) ? { ok: true, value: { id: server, name: labelOf(name), ownerId } } : refused('BAD_ANSWER');
        });
    }
    /** The channels the bot sees in a server (a channel it cannot see is not there: absent does not prove deleted). */
    salons(server) {
        return this.#on([server], async () => {
            const answer = await this.#api.salons(server);
            if (!answer.ok)
                return this.#failed(answer);
            if (!Array.isArray(answer.body.items))
                return refused('BAD_ANSWER');
            return { ok: true, value: answer.body.items.flatMap((item) => salonOf(item) ?? []) };
        });
    }
    /**
     * The voice channel a person is in now, or null when Discord says they are in none (`Unknown Voice State`); any other answer is a failure, never « not there ». What a line
     * that resumed did not hear.
     */
    voiceOf(server, user) {
        return this.#on([server, user], async () => {
            const answer = await this.#api.voiceState(server, user);
            if (!answer.ok)
                return answer.kind === 'NOT_IN_VOICE' ? { ok: true, value: null } : this.#failed(answer);
            const { user_id: who, channel_id: channel } = answer.body;
            return who === user && (channel === null || (0, ids_js_1.isSnowflake)(channel)) ? { ok: true, value: channel } : refused('BAD_ANSWER');
        });
    }
    /** A channel seen by the owner of the server, its administrators and the bot. A second call makes a second one. */
    create(server, spec) {
        return this.#on([server, ...(spec.parentId === undefined ? [] : [spec.parentId])], async () => {
            const bot = await this.#botId();
            if (typeof bot !== 'string')
                return bot;
            const { topic, ...untitled } = spec;
            const voice = spec.kind === 'voice';
            const answer = await this.#api.createSalon(server, {
                ...this.#fields(voice ? untitled : spec), type: TYPES[spec.kind],
                permission_overwrites: [
                    { id: server, type: OVERWRITE_ROLE, allow: '0', deny: String(VIEW_CHANNEL) },
                    { id: bot, type: OVERWRITE_MEMBER, allow: String(voice ? exports.VOICE_ACCESS : exports.SALON_ACCESS), deny: '0' },
                ],
            });
            return this.#salonIn(answer);
        });
    }
    /** Renames a channel, changes its topic, or moves it to another category. Who sees it does not change. */
    update(salon, change) {
        return this.#on([salon, ...(change.parentId === undefined ? [] : [change.parentId])], async () => this.#salonIn(await this.#api.updateSalon(salon, this.#fields(change))));
    }
    /** The bot leaves; a server it is no longer in is left. */
    leave(server) {
        return this.#on([server], async () => {
            const answer = await this.#api.leaveServer(server);
            return answer.ok || answer.kind === 'SERVER_NOT_FOUND' || answer.kind === 'NOT_FOUND' ? { ok: true, value: null } : this.#failed(answer);
        });
    }
    /** The words the host gave, masked and within Discord's bounds. */
    #fields({ name, topic, parentId }) {
        return {
            ...(name === undefined ? {} : { name: (0, md_js_1.boundCodePoints)(this.#redact((0, md_js_1.cleanInbound)(name)), exports.MAX_SALON_NAME) }),
            ...(topic === undefined ? {} : { topic: (0, md_js_1.boundCodePoints)(this.#redact((0, md_js_1.cleanInbound)(topic)), exports.MAX_SALON_TOPIC) }),
            ...(parentId === undefined ? {} : { parent_id: parentId }),
        };
    }
    /** The bot's own user id, asked once: the entry that lets it into a channel it hides from everyone must name it, or it locks itself out. */
    async #botId() {
        if (this.#bot !== null)
            return this.#bot;
        const answer = await this.#api.me();
        if (!answer.ok)
            return this.#failed(answer);
        if (!(0, ids_js_1.isSnowflake)(answer.body.id))
            return refused('BAD_ANSWER');
        this.#bot = answer.body.id;
        return this.#bot;
    }
    #salonIn(answer) {
        if (!answer.ok)
            return this.#failed(answer);
        const salon = salonOf(answer.body);
        return salon === null ? refused('BAD_ANSWER') : { ok: true, value: salon };
    }
    #failed(answer) {
        const { code = 'OTHER', retryAfterMs } = (0, failures_js_1.failureResult)(answer, this.#clock());
        return { ok: false, code, ...(retryAfterMs === undefined ? {} : { retryAfterMs }) };
    }
    /** Ids are judged before they reach an address. */
    #on(ids, work) {
        return ids.every(ids_js_1.isSnowflake) ? this.#queued(work) : Promise.resolve(refused('BAD_ID'));
    }
    async #queued(work) {
        try {
            const outcome = await this.#queue.run(work);
            return outcome === index_js_1.QUEUE_FULL ? refused('QUEUE_FULL') : outcome;
        }
        catch {
            return refused('DISCORD_ERROR');
        }
    }
}
Object.defineProperty(exports, "DiscordServers", { enumerable: true, get: function () { return DiscordServers; } });
