"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isUserId = exports.isEventId = exports.isRoomId = void 0;
Object.defineProperty(exports, "serverOf", { enumerable: true, get: function () { return serverOf; } });
Object.defineProperty(exports, "sameUser", { enumerable: true, get: function () { return sameUser; } });
Object.defineProperty(exports, "instanceOfUser", { enumerable: true, get: function () { return instanceOfUser; } });
Object.defineProperty(exports, "eventRawId", { enumerable: true, get: function () { return eventRawId; } });
Object.defineProperty(exports, "txnIdOf", { enumerable: true, get: function () { return txnIdOf; } });
Object.defineProperty(exports, "contentDigest", { enumerable: true, get: function () { return contentDigest; } });
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// Matrix identifiers (spec « Appendices: identifier grammar »): their shapes as this connector accepts them, the raw ids the
// host hashes (`refOf`) for its message refs, and the transaction ids that make a send idempotent.
const node_crypto_1 = require("node:crypto");
/**
 * `!opaque:server` (room versions up to 11) or `!opaque` (version 12: the id is the base64url hash of the create event, no server
 * part; the opaque part is then URL-safe base64 only, so nothing a path or a header could misread); 255 bytes at most by the spec.
 */
const ROOM_ID = /^!(?:[\x21-\x39\x3b-\x7e]{1,200}:[A-Za-z0-9.:[\]-]{1,230}|[A-Za-z0-9_-]{1,254})$/;
/** `$` + an opaque id (room v3+: 43-44 base64 characters; older rooms `$opaque:server`). */
const EVENT_ID = /^\$[\x21-\x7e]{1,254}$/;
/** `@localpart:server`; the localpart is checked loosely (historical ids are wider than today's grammar), no blank, no control. */
const USER_ID = /^@[\x21-\x39\x3b-\x7e]{1,200}:[A-Za-z0-9.:[\]-]{1,230}$/;
/** The part of a user id this connector turns into an `instance` when the host names none. */
const INSTANCE_FROM_USER = /^@([a-z0-9._-]{1,64}):([A-Za-z0-9.-]{1,60}(?::\d{1,5})?)$/;
const isRoomId = (value) => typeof value === 'string' && value.length <= 255 && ROOM_ID.test(value);
Object.defineProperty(exports, "isRoomId", { enumerable: true, get: function () { return isRoomId; } });
const isEventId = (value) => typeof value === 'string' && value.length <= 255 && EVENT_ID.test(value);
Object.defineProperty(exports, "isEventId", { enumerable: true, get: function () { return isEventId; } });
const isUserId = (value) => typeof value === 'string' && value.length <= 255 && USER_ID.test(value);
Object.defineProperty(exports, "isUserId", { enumerable: true, get: function () { return isUserId; } });
/** The server part of a user id (`example.org`, `example.org:8448`). */
function serverOf(userId) {
    return userId.slice(userId.indexOf(':') + 1).toLowerCase();
}
/** True when two user ids name the same person: the localpart is case-sensitive, the server name is not. */
function sameUser(a, b) {
    return a.slice(0, a.indexOf(':')) === b.slice(0, b.indexOf(':')) && serverOf(a) === serverOf(b);
}
/** `bot:example.org` for `@bot:example.org` when it fits an audience (`[A-Za-z0-9_.:-]`); null otherwise (the host then names one). */
function instanceOfUser(userId) {
    const match = INSTANCE_FROM_USER.exec(userId);
    return match === null ? null : `${match[1] ?? ''}:${match[2] ?? ''}`;
}
/**
 * The raw id the host and the connector hash for one event of one room (`refOf(eventRawId(room, event))`): the `messageRef`,
 * `replyToRef` and an edit's `target.messageId` carry that keyed ref. The room is part of it, so a reply that names an event
 * of ANOTHER room (an event id is not a secret) never matches a card the host sent elsewhere. A host that kept the `sent` event
 * ids of a delivery (`ExecuteOutcome.sent`) hashes `eventRawId(<room it sent to>, <event id>)` to resolve a `replyToRef`.
 */
function eventRawId(roomId, eventId) {
    return `evt:${roomId}:${eventId}`;
}
/**
 * A transaction id (`PUT …/send/{type}/{txnId}`, `…/redact/{eventId}/{txnId}`) derived from the parts of what is sent: the
 * same delivery key, room and chunk give the same id on every retry. The homeserver answers a repeated id with the event it
 * already made only WITHIN its transaction cache window (spec: a transaction id is scoped to one device — one access token — and
 * one endpoint; how long a server keeps it is its own choice: Synapse's retention is « à confirmer »), so a resend after that
 * window, or from another device, can make a second message. `vcc` + 32 base64url characters (192 bits).
 */
function txnIdOf(...parts) {
    const digest = (0, node_crypto_1.createHash)('sha256').update(parts.map((part) => `${part.length}:${part}`).join('|'), 'utf8').digest('base64url');
    return `vcc${digest.slice(0, 32)}`;
}
/** A short digest of a content object, to give two different edits of one message two transaction ids. */
function contentDigest(content) {
    return (0, node_crypto_1.createHash)('sha256').update(JSON.stringify(content), 'utf8').digest('base64url').slice(0, 22);
}
