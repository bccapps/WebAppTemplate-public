"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RoomDirectory = exports.UNREADABLE_TTL_MS = exports.MAX_ROOMS = void 0;
Object.defineProperty(exports, "activeMembers", { enumerable: true, get: function () { return activeMembers; } });
Object.defineProperty(exports, "directOf", { enumerable: true, get: function () { return directOf; } });
Object.defineProperty(exports, "isEncryptionEvent", { enumerable: true, get: function () { return isEncryptionEvent; } });
Object.defineProperty(exports, "inviteDecision", { enumerable: true, get: function () { return inviteDecision; } });
Object.defineProperty(exports, "isRoomScoped", { enumerable: true, get: function () { return isRoomScoped; } });
const api_js_1 = require("./api.js");
const failures_js_1 = require("./failures.js");
const ids_js_1 = require("./ids.js");
const recent_js_1 = require("./recent.js");
/** Rooms remembered at most; the oldest is forgotten beyond (it is read again when it speaks). */
exports.MAX_ROOMS = 5_000;
/**
 * How long a room whose members cannot be read (403, 404, another 4xx, an oversized answer: all about THAT room) stays « not
 * direct » before it is read again: 5 minutes, so a poisoned room costs one read per 5 minutes and never blocks the others.
 */
exports.UNREADABLE_TTL_MS = 5 * 60_000;
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
/** The members that count (joined or invited) of a `/members` answer. */
function activeMembers(json) {
    const members = new Set();
    const chunk = Array.isArray(json.chunk) ? json.chunk : [];
    for (const event of chunk) {
        if (!isRecord(event) || event.type !== 'm.room.member' || !(0, ids_js_1.isUserId)(event.state_key) || !isRecord(event.content))
            continue;
        if (event.content.membership === 'join' || event.content.membership === 'invite')
            members.add(event.state_key);
    }
    return members;
}
/** Direct = exactly two members that count, the bot one of them; the peer is the other. */
function directOf(members, self) {
    if (members.size !== 2 || !members.has(self))
        return { direct: false };
    const peer = [...members].find((member) => member !== self);
    return peer === undefined ? { direct: false } : { direct: true, peer };
}
/** True for one stripped / timeline state event that turns encryption on. */
function isEncryptionEvent(event) {
    return isRecord(event) && event.type === 'm.room.encryption' && event.state_key === '';
}
/**
 * What to do with an invite (`rooms.invite[id].invite_state.events`, stripped state): join a DIRECT invite (`is_direct` on the
 * bot's member event, sent by a person of an allowed server) of an UNENCRYPTED room; reject the others with a fixed code
 * (`autoJoin: 'never'` leaves every invite to the host). Stripped state is the inviter's word: the room is checked again
 * (membership, encryption) once joined, before anything is read or sent.
 */
function inviteDecision(stripped, policy) {
    if (policy.autoJoin === 'never')
        return { action: 'wait' };
    const own = stripped.find((event) => isRecord(event) && event.type === 'm.room.member' && event.state_key === policy.self);
    if (!isRecord(own) || !(0, ids_js_1.isUserId)(own.sender) || !isRecord(own.content) || own.content.membership !== 'invite')
        return { action: 'reject', code: 'INVITE_MALFORMED' };
    if (policy.allowedServers !== undefined && !policy.allowedServers.has((0, ids_js_1.serverOf)(own.sender)))
        return { action: 'reject', code: 'INVITE_SERVER_REFUSED' };
    if (own.content.is_direct !== true)
        return { action: 'reject', code: 'INVITE_NOT_DIRECT' };
    return stripped.some(isEncryptionEvent) ? { action: 'reject', code: 'INVITE_ENCRYPTED' } : { action: 'join' };
}
/** A refusal that is about the room itself (the bot is not in it, it does not exist): never retried, never the bot's credentials. */
function isRoomRefusal(failure) {
    return failure.transport === undefined && (failure.status === 403 || failure.status === 404) && failure.errcode !== 'M_UNKNOWN_TOKEN' && failure.errcode !== 'M_MISSING_TOKEN';
}
/**
 * A failure that is about THAT room, not about the account or the server: a 4xx other than a refused token, a rate limit, a
 * time-out or a consent request, or an answer too large to read (`BODY_TOO_LARGE`, which the core classes as transient but which
 * a retry never cures). Every other failure (no answer, 429, 5xx, token refused, address refused) stops the poll or the send.
 */
function isRoomScoped(failure) {
    if (failure.transport === 'BODY_TOO_LARGE')
        return true;
    const client = failure.transport === undefined && failure.status >= 400 && failure.status < 500;
    return client && !(0, failures_js_1.isTransient)(failure) && !(0, failures_js_1.isTokenRefused)(failure) && failure.errcode !== 'M_CONSENT_NOT_GIVEN';
}
/** The rooms the connector has looked at: facts read once, forgotten on a membership change. */
class RoomDirectory {
    #api;
    #self;
    #now;
    #facts = new Map();
    #encrypted = new recent_js_1.RecentSet(exports.MAX_ROOMS);
    constructor(api, self, now = Date.now) {
        this.#api = api;
        this.#self = self;
        this.#now = now;
    }
    /** A membership event of the room went by: read its members again next time. */
    forget(roomId) {
        this.#facts.delete(roomId);
    }
    markEncrypted(roomId) {
        this.#encrypted.add(roomId);
        const known = this.#facts.get(roomId);
        if (known !== undefined)
            this.#facts.set(roomId, { ...known, facts: { ...known.facts, encrypted: true } });
    }
    /**
     * The facts of a room: the cache when it holds them (poll side), else read from the homeserver. A failure that is about THAT
     * room (`isRoomScoped`: the bot is not in it, an oversized member list…) is a fact, « not direct, unreadable », kept for
     * `UNREADABLE_TTL_MS`. Any other failure (no answer, rate limit, 5xx, token refused, address refused) comes back as the
     * failure and nothing is cached.
     */
    async factsOf(roomId) {
        const cached = this.#facts.get(roomId);
        return cached !== undefined && (cached.until === null || cached.until > this.#now()) ? cached.facts : this.freshFactsOf(roomId);
    }
    /** The facts read from the homeserver NOW (one `/members` GET, bypassing the cache; the cache is refreshed): what a send checks. */
    async freshFactsOf(roomId) {
        const members = await this.#api.call({ method: 'GET', path: `/_matrix/client/v3/rooms/${(0, api_js_1.seg)(roomId)}/members`, query: { not_membership: 'leave' }, lane: 'room', idempotent: true, maxBodyBytes: 4 * 1024 * 1024 });
        if (!members.ok)
            return this.#unreadable(roomId, members);
        const direct = directOf(activeMembers(members.json), this.#self);
        const encrypted = direct.direct ? await this.#encryptionOf(roomId) : this.#encrypted.has(roomId);
        if (typeof encrypted !== 'boolean')
            return this.#unreadable(roomId, encrypted);
        return this.#remember(roomId, { ...direct, encrypted });
    }
    #unreadable(roomId, failure) {
        if (!isRoomScoped(failure))
            return failure;
        return this.#remember(roomId, { direct: false, encrypted: this.#encrypted.has(roomId), unreadable: true }, this.#now() + exports.UNREADABLE_TTL_MS);
    }
    /** `GET /rooms/{id}/state/m.room.encryption/`: 200 = on; 404 (`M_NOT_FOUND`) = off; a transient failure is returned. */
    async #encryptionOf(roomId) {
        if (this.#encrypted.has(roomId))
            return true;
        const state = await this.#api.call({ method: 'GET', path: `/_matrix/client/v3/rooms/${(0, api_js_1.seg)(roomId)}/state/m.room.encryption/`, lane: 'room', idempotent: true });
        if (state.ok)
            return true;
        if (state.status === 404)
            return false;
        return isRoomRefusal(state) ? true : state;
    }
    #remember(roomId, facts, until = null) {
        this.#facts.delete(roomId);
        if (this.#facts.size >= exports.MAX_ROOMS)
            this.#facts.delete(this.#facts.keys().next().value ?? '');
        if (facts.encrypted)
            this.#encrypted.add(roomId);
        this.#facts.set(roomId, { facts, until });
        return facts;
    }
}
Object.defineProperty(exports, "RoomDirectory", { enumerable: true, get: function () { return RoomDirectory; } });
