"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Syncer = exports.MatrixPollError = exports.MAX_JOINS_PER_POLL = exports.MIN_SPACING_MS = exports.SYNC_TIMEOUT_MS = void 0;
const api_js_1 = require("./api.js");
const content_js_1 = require("./content.js");
const failures_js_1 = require("./failures.js");
const ids_js_1 = require("./ids.js");
const recent_js_1 = require("./recent.js");
const rooms_js_1 = require("./rooms.js");
const syncBody_js_1 = require("./syncBody.js");
/** Milliseconds the homeserver holds a `/sync` open when nothing comes. */
exports.SYNC_TIMEOUT_MS = 25_000;
/** Between two polls that succeeded (the long poll already waits). */
exports.MIN_SPACING_MS = 1_000;
/** Event ids remembered to hand each event on once (the core dedupes too). */
const SEEN_MAX = 4_096;
/** Room ids remembered as refused (encrypted, not direct, left): the oldest is forgotten beyond, a room that comes back is judged again. */
const REFUSED_MAX = 1_024;
/**
 * Invites joined per poll: the others of that poll are neither joined nor rejected (they stay pending on the homeserver, the
 * host or the person can invite again), so a flood of invites cannot make one poll join, then read, an unbounded number of rooms.
 */
exports.MAX_JOINS_PER_POLL = 10;
const NOTICE_MAX_CHARS = 300;
/** A failed poll: the message IS the code. */
class MatrixPollError extends Error {
    code;
    constructor(code) {
        super(code);
        this.name = 'MatrixPollError';
        this.code = code;
    }
}
Object.defineProperty(exports, "MatrixPollError", { enumerable: true, get: function () { return MatrixPollError; } });
/** What the person of a direct room read since the last batch, as one entry of it (`m.receipt`, their id, the events); nothing for another room. */
function readsOf(room, facts) {
    if (!facts.direct || facts.peer === undefined)
        return [];
    const read = (0, syncBody_js_1.readEventsOf)(room.receipts, facts.peer);
    return read.length === 0 ? [] : [{ roomId: room.roomId, event: { type: syncBody_js_1.RECEIPT_TYPE, sender: facts.peer, read }, room: facts }];
}
class Syncer {
    #o;
    #since;
    #pending = null;
    #busy = false;
    #failures = 0;
    #last;
    #lastCode = null;
    #seen = new recent_js_1.RecentSet(SEEN_MAX);
    #refused = new recent_js_1.RecentSet(REFUSED_MAX);
    constructor(options) {
        this.#o = options;
        this.#since = options.since;
    }
    /** The token of the last `/sync` started: every batch before it was handed on (the host may persist it). */
    get since() {
        return this.#since;
    }
    health() {
        const asked = this.#last === undefined ? 0 : ((0, failures_js_1.retryAfterOf)(this.#last, this.#o.now()) ?? 0);
        return { failures: this.#failures, lastCode: this.#lastCode, nextDelayMs: this.#failures === 0 ? exports.MIN_SPACING_MS : Math.max((0, failures_js_1.backoffMs)(this.#failures), asked) };
    }
    async poll() {
        if (this.#busy)
            throw new MatrixPollError('POLL_BUSY');
        this.#busy = true;
        try {
            return await this.#once();
        }
        finally {
            this.#busy = false;
        }
    }
    async #once() {
        if (this.#pending !== null)
            [this.#since, this.#pending] = [this.#pending, null];
        const priming = this.#since === null;
        const outcome = await this.#sync(priming);
        if (!outcome.ok)
            return this.#fail(outcome);
        const next = (0, syncBody_js_1.nextBatchOf)(outcome.json);
        if (next === null)
            return this.#fail({ ok: false, status: 502, errcode: null });
        const invited = await this.#invites((0, syncBody_js_1.invitesOf)(outcome.json));
        if (invited !== null)
            return this.#fail(invited);
        const events = priming ? [] : await this.#collect((0, syncBody_js_1.joinedRooms)(outcome.json, this.#o.invites.self));
        if (!Array.isArray(events))
            return this.#fail(events);
        this.#succeed(events, next);
        return { kind: syncBody_js_1.BATCH_KIND, events };
    }
    /** One `/sync` (priming: timeline of 1); an answer too large to read is tried again from the same token, smaller. */
    async #sync(priming) {
        let outcome = { ok: false, status: 0, errcode: null };
        for (const limit of priming ? [1] : syncBody_js_1.SYNC_TIMELINE_LIMITS) {
            const query = { filter: (0, syncBody_js_1.syncFilter)(limit), timeout: priming ? '0' : String(exports.SYNC_TIMEOUT_MS), set_presence: 'offline', ...(priming ? {} : { since: this.#since ?? '' }) };
            outcome = await this.#o.api.call({ method: 'GET', path: '/_matrix/client/v3/sync', query, lane: 'sync', idempotent: true, timeoutMs: exports.SYNC_TIMEOUT_MS + 15_000, maxBodyBytes: 16 * 1024 * 1024 });
            if (outcome.ok || outcome.transport !== 'BODY_TOO_LARGE')
                return outcome;
            this.#o.tracer?.emit('conv.connector.sync_too_large', 'warn', { channel: this.#o.channel, limit });
        }
        return outcome;
    }
    #succeed(events, next) {
        [this.#failures, this.#last, this.#lastCode, this.#pending] = [0, undefined, null, next];
        for (const { event } of events) {
            const id = (0, syncBody_js_1.eventIdOf)(event);
            if (id !== null)
                this.#seen.add(id);
        }
    }
    /** The message events of the joined rooms, each with its room's facts; a transient look-up failure instead. */
    async #collect(rooms) {
        const events = [];
        for (const room of rooms) {
            if (room.membershipChanged || room.accessChanged)
                this.#o.rooms.forget(room.roomId);
            if (room.encryptionSeen)
                this.#o.rooms.markEncrypted(room.roomId);
            if (room.messages.length === 0 && room.receipts.length === 0)
                continue;
            const facts = await this.#o.rooms.factsOf(room.roomId);
            if ('ok' in facts)
                return facts;
            const refused = await this.#housekeep(room.roomId, facts);
            if (refused !== null)
                return refused;
            events.push(...this.#fresh(room, facts), ...readsOf(room, facts));
        }
        return events;
    }
    /** An encrypted direct room is refused (notice, leave); a room that is not direct is left once (a room whose members could not be read is not). */
    #housekeep(roomId, facts) {
        if (facts.direct && facts.encrypted)
            return this.#refuseEncrypted(roomId);
        return facts.direct || facts.unreadable === true ? Promise.resolve(null) : this.#refuseNotDirect(roomId);
    }
    /** The events of a room not handed on yet, minus a person's « edit » of an event this connector sent (see the README, host duties). */
    #fresh(room, facts) {
        return room.messages.flatMap((event) => {
            const id = (0, syncBody_js_1.eventIdOf)(event);
            if (id !== null && this.#seen.has(id))
                return [];
            const replaced = (0, syncBody_js_1.replacedEventOf)(event);
            if (replaced !== null && this.#o.own.has(replaced) && (0, syncBody_js_1.senderOf)(event) !== this.#o.invites.self) {
                this.#o.tracer?.emit('conv.connector.edit_dropped', 'warn', { channel: this.#o.channel, reason: 'EDIT_OF_BOT_MESSAGE' });
                return [];
            }
            return [{ roomId: room.roomId, event, room: facts }];
        });
    }
    async #invites(invites) {
        let joins = 0;
        for (const { roomId, stripped } of invites) {
            const decision = (0, rooms_js_1.inviteDecision)(stripped, this.#o.invites);
            if (decision.action === 'wait')
                continue;
            if (decision.action === 'join' && (joins += 1) > exports.MAX_JOINS_PER_POLL) {
                this.#o.tracer?.emit('conv.connector.invite', 'warn', { channel: this.#o.channel, outcome: 'JOIN_CAP' });
                continue;
            }
            const outcome = await this.#answer(roomId, decision);
            if (outcome !== null)
                return outcome;
            this.#o.tracer?.emit('conv.connector.invite', 'info', { channel: this.#o.channel, outcome: decision.action === 'join' ? 'JOINED' : decision.code });
        }
        return null;
    }
    /** Joins an invite (the room is judged again once joined: its old refusals and facts are forgotten) or rejects it with the host's reason. */
    async #answer(roomId, decision) {
        if (decision.action === 'reject')
            return this.#leave(roomId, decision.code === 'INVITE_ENCRYPTED' ? this.#o.notices.encrypted : decision.code === 'INVITE_NOT_DIRECT' ? this.#o.notices.notDirect : undefined);
        const joined = await this.#roomCall(roomId, 'join', {});
        if (joined !== null)
            return joined;
        this.#refused.delete(roomId);
        this.#o.rooms.forget(roomId);
        return null;
    }
    /** An encrypted direct room: the host's notice once (plain `m.notice`, no user data), then the bot leaves it, with the notice as reason. */
    async #refuseEncrypted(roomId) {
        if (this.#refused.has(roomId))
            return null;
        const notice = this.#notice(this.#o.notices.encrypted);
        if (notice !== undefined) {
            const path = `/_matrix/client/v3/rooms/${(0, api_js_1.seg)(roomId)}/send/m.room.message/${(0, api_js_1.seg)((0, ids_js_1.txnIdOf)('refuse', roomId))}`;
            const sent = await this.#o.api.call({ method: 'PUT', path, body: (0, content_js_1.noticeContent)(notice), lane: 'send', idempotent: true });
            if (!sent.ok && (0, failures_js_1.isTransient)(sent))
                return sent;
        }
        const left = await this.#leave(roomId, this.#o.notices.encrypted);
        if (left !== null)
            return left;
        this.#refused.add(roomId);
        this.#o.rooms.forget(roomId);
        this.#o.tracer?.emit('conv.connector.room_refused', 'warn', { channel: this.#o.channel, reason: 'ENCRYPTED_ROOM' });
        return null;
    }
    /** A joined room that is not direct (a third member, a left peer): the bot leaves it once, the host's `notDirect` phrase as reason. */
    async #refuseNotDirect(roomId) {
        if (this.#refused.has(roomId))
            return null;
        const left = await this.#leave(roomId, this.#o.notices.notDirect);
        if (left !== null)
            return left;
        this.#refused.add(roomId);
        this.#o.rooms.forget(roomId);
        this.#o.tracer?.emit('conv.connector.room_refused', 'warn', { channel: this.#o.channel, reason: 'NOT_DIRECT' });
        return null;
    }
    #leave(roomId, reason) {
        const notice = this.#notice(reason);
        return this.#roomCall(roomId, 'leave', notice === undefined ? {} : { reason: notice });
    }
    /** `POST /rooms/{id}/join|leave`: a transient failure is returned (the poll is retried); a refusal of the room is settled. */
    async #roomCall(roomId, action, body) {
        const outcome = await this.#o.api.call({ method: 'POST', path: `/_matrix/client/v3/rooms/${(0, api_js_1.seg)(roomId)}/${action}`, body, lane: 'room', idempotent: true });
        return !outcome.ok && (0, failures_js_1.isTransient)(outcome) ? outcome : null;
    }
    #notice(text) {
        if (text === undefined)
            return undefined;
        const masked = [...this.#o.redactor(text)].slice(0, NOTICE_MAX_CHARS).join('').trim();
        return masked === '' ? undefined : masked;
    }
    #fail(failure) {
        [this.#failures, this.#last, this.#lastCode] = [this.#failures + 1, failure, (0, failures_js_1.pollCodeOf)(failure)];
        this.#o.tracer?.emit('conv.connector.poll_failed', 'warn', { channel: this.#o.channel, reason: this.#lastCode, failures: this.#failures });
        throw new MatrixPollError(this.#lastCode);
    }
}
Object.defineProperty(exports, "Syncer", { enumerable: true, get: function () { return Syncer; } });
