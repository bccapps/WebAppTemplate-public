"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MatrixSender = void 0;
const index_js_1 = require("../../core/cjs/index.js");
const api_js_1 = require("./api.js");
const content_js_1 = require("./content.js");
const failures_js_1 = require("./failures.js");
const ids_js_1 = require("./ids.js");
const refused = (code) => ({ result: (0, index_js_1.failedResult)('permanent', code), sent: [] });
class MatrixSender {
    #api;
    #rooms;
    #now;
    #own;
    constructor(api, rooms, now, own) {
        this.#api = api;
        this.#rooms = rooms;
        this.#now = now;
        this.#own = own;
    }
    /** The room checked and every chunk built and fitted, or the outcome that refuses the request. */
    async #prepare(request) {
        const roomId = request.target.address;
        const { peer } = request.target;
        if (!(0, ids_js_1.isRoomId)(roomId))
            return refused('BAD_ADDRESS');
        if (peer !== undefined && !(0, ids_js_1.isUserId)(peer))
            return refused('BAD_PEER');
        if (request.target.thread !== undefined && !(0, ids_js_1.isEventId)(request.target.thread))
            return refused('BAD_THREAD');
        if (request.buttons.length > 0 || request.plan.buttons.length > 0)
            return refused('BUTTONS_UNSUPPORTED');
        const contents = request.plan.chunks.map((chunk) => (0, content_js_1.fitted)((0, content_js_1.textContent)(chunk, request.plan.markup)));
        if (contents.some((content) => content === null))
            return refused('TEXT_TOO_LONG');
        const room = await this.#rooms.freshFactsOf(roomId);
        if ('ok' in room)
            return { result: (0, failures_js_1.failureResult)(room, this.#now()), sent: [] };
        if (!room.direct)
            return refused('NOT_DIRECT');
        if (peer !== undefined && (room.peer === undefined || !(0, ids_js_1.sameUser)(room.peer, peer)))
            return refused('PEER_MISMATCH');
        if (room.encrypted)
            return refused('ENCRYPTED_ROOM');
        return { roomId, contents: contents };
    }
    #put(roomId, txnId, content) {
        const path = `/_matrix/client/v3/rooms/${(0, api_js_1.seg)(roomId)}/send/m.room.message/${(0, api_js_1.seg)(txnId)}`;
        return this.#api.call({ method: 'PUT', path, body: content, lane: 'send', idempotent: true });
    }
    #done(sent, attachments, code) {
        return { result: attachments > 0 ? (0, index_js_1.sentResult)('ATTACHMENTS_SKIPPED') : (0, index_js_1.sentResult)(code), sent };
    }
    async send(request) {
        const prepared = await this.#prepare(request);
        if (!('roomId' in prepared))
            return prepared;
        if (prepared.contents.length === 0)
            return { result: { status: 'skipped', code: 'NOTHING_TO_SEND' }, sent: [] };
        const sent = [];
        for (const [index, content] of prepared.contents.entries()) {
            const outcome = await this.#put(prepared.roomId, (0, ids_js_1.txnIdOf)('send', prepared.roomId, request.key, String(index)), (0, content_js_1.inThread)(content, request.target.thread));
            const eventId = outcome.ok ? outcome.json.event_id : undefined;
            if (!outcome.ok)
                return { result: (0, failures_js_1.failureResult)(outcome, this.#now()), sent };
            if (!(0, ids_js_1.isEventId)(eventId))
                return { result: (0, index_js_1.failedResult)('transient', 'NO_EVENT_ID'), sent };
            sent.push(eventId);
            this.#own.add(eventId);
        }
        return this.#done(sent, request.plan.attachments.length);
    }
    async edit(request) {
        if (request.previous.length === 0 || !request.previous.every(ids_js_1.isEventId))
            return refused('BAD_PREVIOUS');
        const prepared = await this.#prepare(request);
        if (!('roomId' in prepared))
            return prepared;
        if (prepared.contents.length === 0)
            return { result: { status: 'skipped', code: 'NOTHING_TO_SEND' }, sent: [...request.previous] };
        const sent = [];
        for (const [index, content] of prepared.contents.entries()) {
            const outcome = await this.#editOne(prepared.roomId, request, index, content);
            if (typeof outcome !== 'string')
                return { result: outcome, sent };
            sent.push(outcome);
            this.#own.add(outcome);
        }
        const surplus = await this.#redactAll(prepared.roomId, request.previous.slice(prepared.contents.length));
        return surplus === null ? this.#done(sent, request.plan.attachments.length, 'EDITED') : { result: surplus, sent };
    }
    /** One chunk of an edit: the replacement of the event sent for it (kept ref: the original), or a new message; the ref or the failure. */
    async #editOne(roomId, request, index, content) {
        const original = request.previous[index];
        const body = original === undefined ? (0, content_js_1.inThread)(content, request.target.thread) : (0, content_js_1.fittedEdit)(original, content);
        if (body === null)
            return (0, index_js_1.failedResult)('permanent', 'TEXT_TOO_LONG');
        const txnId = (0, ids_js_1.txnIdOf)('edit', roomId, request.key, String(index), original ?? '', (0, ids_js_1.contentDigest)(body));
        const outcome = await this.#put(roomId, txnId, body);
        if (!outcome.ok)
            return (0, failures_js_1.failureResult)(outcome, this.#now());
        const eventId = outcome.json.event_id;
        if (original !== undefined)
            return original;
        return (0, ids_js_1.isEventId)(eventId) ? eventId : (0, index_js_1.failedResult)('transient', 'NO_EVENT_ID');
    }
    /** Redacts events (`PUT /rooms/{id}/redact/{event}/{txnId}`); one already gone counts as done. Null when all went. */
    async #redactAll(roomId, eventIds) {
        for (const eventId of eventIds) {
            const path = `/_matrix/client/v3/rooms/${(0, api_js_1.seg)(roomId)}/redact/${(0, api_js_1.seg)(eventId)}/${(0, api_js_1.seg)((0, ids_js_1.txnIdOf)('redact', roomId, eventId))}`;
            const outcome = await this.#api.call({ method: 'PUT', path, body: {}, lane: 'send', idempotent: true });
            if (!outcome.ok && outcome.status !== 404)
                return (0, failures_js_1.failureResult)(outcome, this.#now());
        }
        return null;
    }
    async remove(request) {
        if (!(0, ids_js_1.isRoomId)(request.target.address))
            return (0, index_js_1.failedResult)('permanent', 'BAD_ADDRESS');
        if (!request.refs.every(ids_js_1.isEventId))
            return (0, index_js_1.failedResult)('permanent', 'BAD_REF');
        if (request.refs.length === 0)
            return { status: 'skipped', code: 'NOTHING_TO_DELETE' };
        return (await this.#redactAll(request.target.address, request.refs)) ?? (0, index_js_1.sentResult)('DELETED');
    }
}
Object.defineProperty(exports, "MatrixSender", { enumerable: true, get: function () { return MatrixSender; } });
