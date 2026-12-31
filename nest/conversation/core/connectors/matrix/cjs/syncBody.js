"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SYNC_FILTER = exports.SYNC_TIMELINE_LIMITS = exports.MESSAGE_TYPES = exports.BATCH_KIND = exports.RECEIPT_TYPE = void 0;
Object.defineProperty(exports, "syncFilter", { enumerable: true, get: function () { return syncFilter; } });
Object.defineProperty(exports, "joinedRooms", { enumerable: true, get: function () { return joinedRooms; } });
Object.defineProperty(exports, "invitesOf", { enumerable: true, get: function () { return invitesOf; } });
Object.defineProperty(exports, "nextBatchOf", { enumerable: true, get: function () { return nextBatchOf; } });
Object.defineProperty(exports, "readEventsOf", { enumerable: true, get: function () { return readEventsOf; } });
Object.defineProperty(exports, "eventIdOf", { enumerable: true, get: function () { return eventIdOf; } });
Object.defineProperty(exports, "replacedEventOf", { enumerable: true, get: function () { return replacedEventOf; } });
Object.defineProperty(exports, "senderOf", { enumerable: true, get: function () { return senderOf; } });
const ids_js_1 = require("./ids.js");
/** The only ephemeral event read: who read what (typing notices never are). */
exports.RECEIPT_TYPE = 'm.receipt';
/** Events one receipt of a person is read for (a person has one mark a room; the rest is noise). */
const MAX_READ_EVENTS = 20;
/** The kind of the batch `poll()` returns (and the only body `parseUpdate` reads). */
exports.BATCH_KIND = 'vcc.matrix.batch/1';
/** The event types `parseUpdate` looks at; membership, encryption, join-rule and history events only steer the room facts. */
exports.MESSAGE_TYPES = new Set(['m.room.message', 'm.room.encrypted']);
/**
 * The timeline limits a `/sync` is tried with, in order: 50 events a room, then — only when the answer is too large to read
 * (`BODY_TOO_LARGE`) — 5, then 1, each time from the SAME `since` token. A smaller limit makes the homeserver keep the newest
 * events of a room and flag it `limited`: the older ones of that window are SKIPPED, never caught up (the price of a poll that
 * recovers instead of failing forever on the same oversized answer). The first sync (priming) asks for 1: it reads no history.
 */
exports.SYNC_TIMELINE_LIMITS = [50, 5, 1];
/** The state events that change a room's facts (who is in it, whether it is encrypted, who can join it, who can read it). */
const FACT_TYPES = ['m.room.member', 'm.room.encryption', 'm.room.join_rules', 'm.room.history_visibility'];
const ACCESS_TYPES = new Set(['m.room.join_rules', 'm.room.history_visibility']);
/**
 * The filter of a `/sync` (sent inline: the spec accepts a JSON object as the `filter` parameter): no presence, no account
 * data, no ephemeral event but the read receipts, a timeline of at most `limit` messages, encrypted events and the state events that change the
 * facts. No lazy loading of members: the rooms' facts are read with `/members`, never from this state.
 */
function syncFilter(limit) {
    return JSON.stringify({
        presence: { not_types: ['*'] },
        account_data: { not_types: ['*'] },
        room: {
            timeline: { limit, types: ['m.room.message', 'm.room.encrypted', ...FACT_TYPES] },
            state: { types: [...FACT_TYPES] },
            ephemeral: { types: [exports.RECEIPT_TYPE] },
            account_data: { not_types: ['*'] },
        },
    });
}
/** The filter of a normal poll. */
exports.SYNC_FILTER = syncFilter(exports.SYNC_TIMELINE_LIMITS[0] ?? 50);
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const eventsOf = (block) => (isRecord(block) && Array.isArray(block.events) ? block.events : []);
const typeOf = (event) => (isRecord(event) ? event.type : undefined);
/** The rooms of one membership section (`rooms.join`, `rooms.invite`) with a valid room id. */
function section(json, name) {
    const rooms = isRecord(json.rooms) && isRecord(json.rooms[name]) ? json.rooms[name] : {};
    return Object.entries(rooms).filter((entry) => (0, ids_js_1.isRoomId)(entry[0]) && isRecord(entry[1]));
}
/** True for the event that makes `self` JOIN the room (a profile change of a member already joined is not a join). */
function isOwnJoin(event, self) {
    if (!isRecord(event) || event.type !== 'm.room.member' || event.state_key !== self)
        return false;
    const unsigned = isRecord(event.unsigned) ? event.unsigned : {};
    const before = isRecord(unsigned.prev_content) ? unsigned.prev_content : isRecord(event.prev_content) ? event.prev_content : {};
    return isRecord(event.content) && event.content.membership === 'join' && before.membership !== 'join';
}
/** The events after the bot's own (last) join of the batch: what comes before it is history of a room the bot was not in. */
function afterOwnJoin(timeline, self) {
    const joined = timeline.findLastIndex((event) => isOwnJoin(event, self));
    return joined < 0 ? timeline : timeline.slice(joined + 1);
}
/** The joined rooms of an answer; their messages exclude those that come before `self`'s own join event in the same batch. */
function joinedRooms(json, self) {
    return section(json, 'join').map(([roomId, room]) => {
        const timeline = eventsOf(room.timeline);
        const all = [...eventsOf(room.state), ...timeline];
        return {
            roomId,
            messages: afterOwnJoin(timeline, self).filter((event) => exports.MESSAGE_TYPES.has(String(typeOf(event)))),
            receipts: eventsOf(room.ephemeral).filter((event) => typeOf(event) === exports.RECEIPT_TYPE),
            membershipChanged: all.some((event) => typeOf(event) === 'm.room.member'),
            accessChanged: all.some((event) => ACCESS_TYPES.has(String(typeOf(event)))),
            encryptionSeen: all.some((event) => typeOf(event) === 'm.room.encryption' || typeOf(event) === 'm.room.encrypted'),
        };
    });
}
function invitesOf(json) {
    return section(json, 'invite').map(([roomId, room]) => ({ roomId, stripped: eventsOf(room.invite_state) }));
}
/** The `next_batch` token, or null when the answer has none (a malformed answer: the poll fails). */
function nextBatchOf(json) {
    const token = json.next_batch;
    return typeof token === 'string' && /^[\x21-\x7e]{1,1024}$/.test(token) ? token : null;
}
/** Whether one `m.read` entry marks the room itself: no thread, or the main one (a mark in a thread says nothing of the messages around it). */
function isRoomRead(entry) {
    return isRecord(entry) && (entry.thread_id === undefined || entry.thread_id === 'main');
}
/** The events `user` marked as read in these `m.receipt` events (`{ <event>: { "m.read": { <user>: … } } }`), nobody else's. */
function readEventsOf(receipts, user) {
    const read = receipts.flatMap((event) => (isRecord(event) && isRecord(event.content) ? Object.entries(event.content) : [])).filter(([eventId, kinds]) => {
        const readers = isRecord(kinds) && isRecord(kinds['m.read']) ? kinds['m.read'] : {};
        return (0, ids_js_1.isEventId)(eventId) && Object.hasOwn(readers, user) && isRoomRead(readers[user]);
    });
    return [...new Set(read.map(([eventId]) => eventId))].slice(0, MAX_READ_EVENTS);
}
/** The event id of a raw event, when it has a valid one. */
function eventIdOf(event) {
    return isRecord(event) && (0, ids_js_1.isEventId)(event.event_id) ? event.event_id : null;
}
/** The event an `m.replace` event replaces (its `m.relates_to`), or null for any other event. */
function replacedEventOf(event) {
    const content = isRecord(event) && isRecord(event.content) ? event.content : {};
    const relates = isRecord(content['m.relates_to']) ? content['m.relates_to'] : {};
    return relates.rel_type === 'm.replace' && (0, ids_js_1.isEventId)(relates.event_id) ? relates.event_id : null;
}
/** The sender of a raw event, when it is a string. */
function senderOf(event) {
    return isRecord(event) && typeof event.sender === 'string' ? event.sender : null;
}
