"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.userAddress = exports.isInteractionToken = exports.isSnowflake = void 0;
Object.defineProperty(exports, "snowflakeMs", { enumerable: true, get: function () { return snowflakeMs; } });
Object.defineProperty(exports, "parseAddress", { enumerable: true, get: function () { return parseAddress; } });
Object.defineProperty(exports, "sentRefOf", { enumerable: true, get: function () { return sentRefOf; } });
Object.defineProperty(exports, "parseSentRef", { enumerable: true, get: function () { return parseSentRef; } });
Object.defineProperty(exports, "attachmentRefOf", { enumerable: true, get: function () { return attachmentRefOf; } });
Object.defineProperty(exports, "parseAttachmentRef", { enumerable: true, get: function () { return parseAttachmentRef; } });
Object.defineProperty(exports, "messageRawId", { enumerable: true, get: function () { return messageRawId; } });
Object.defineProperty(exports, "userRawId", { enumerable: true, get: function () { return userRawId; } });
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// The shapes of Discord's identifiers and the raw ids the connector and the host hash (`refOf`). A Discord id is a snowflake: a
// decimal string of 17-20 digits whose high bits are the creation time (ms since 2015-01-01, `(id >> 22) + 1420070400000`).
// Users, channels (a DM, a text channel and a THREAD are all channels), messages, applications and interactions are all snowflakes,
// so an id alone does not say what it names: an outbound address is either a channel id or `user:<id>` (the connector opens the DM).
// Everything read from a payload or given by the host is checked against these before it reaches a request, a ref or a result.
const SNOWFLAKE = /^\d{17,20}$/;
const USER_ADDRESS = /^user:(\d{17,20})$/;
const SENT_REF = /^(\d{17,20}):(\d{17,20})$/;
/** An interaction token: base64url-ish, long; it is a 15-minute credential, so its shape is checked before it is put in a URL. */
const INTERACTION_TOKEN = /^[A-Za-z0-9._-]{20,512}$/;
const DISCORD_EPOCH_MS = 1420070400000n;
const isSnowflake = (value) => typeof value === 'string' && SNOWFLAKE.test(value);
Object.defineProperty(exports, "isSnowflake", { enumerable: true, get: function () { return isSnowflake; } });
const isInteractionToken = (value) => typeof value === 'string' && INTERACTION_TOKEN.test(value);
Object.defineProperty(exports, "isInteractionToken", { enumerable: true, get: function () { return isInteractionToken; } });
/** The creation time (ms) a snowflake encodes, or null when it is not one. */
function snowflakeMs(id) {
    return (0, exports.isSnowflake)(id) ? Number((BigInt(id) >> 22n) + DISCORD_EPOCH_MS) : null;
}
function parseAddress(address) {
    if ((0, exports.isSnowflake)(address))
        return { kind: 'channel', id: address };
    const user = typeof address === 'string' ? USER_ADDRESS.exec(address) : null;
    return user === null ? null : { kind: 'user', id: user[1] ?? '' };
}
/** The address form of a user (`user:<id>`). */
const userAddress = (userId) => `user:${userId}`;
Object.defineProperty(exports, "userAddress", { enumerable: true, get: function () { return userAddress; } });
/** The channel ref of a message the connector sent (`ExecuteOutcome.sent`, what `edit` and `delete` take): `<channel>:<message>`. */
function sentRefOf(channel, message) {
    return `${channel}:${message}`;
}
/** The channel and the message of a sent ref, or null when it is not the form `sentRefOf` writes. */
function parseSentRef(ref) {
    const match = SENT_REF.exec(ref);
    return match === null ? null : { channel: match[1] ?? '', message: match[2] ?? '' };
}
const ATTACHMENT_REF = /^(\d{17,20}):(\d{17,20}):(\d{17,20})$/;
/** A file a person sent, named by its message and its own id (its address is signed and expires: it is read again when the file is fetched). */
function attachmentRefOf(channel, message, attachment) {
    return `${channel}:${message}:${attachment}`;
}
/** The parts of an attachment ref, or null when it is not the form `attachmentRefOf` writes. */
function parseAttachmentRef(ref) {
    const match = typeof ref === 'string' ? ATTACHMENT_REF.exec(ref) : null;
    return match === null ? null : { channel: match[1] ?? '', message: match[2] ?? '', attachment: match[3] ?? '' };
}
/**
 * The raw id the host and the connector hash for the channel's own message (`refOf(messageRawId(channel, message))`): the
 * `messageRef` of an inbound update carries that keyed ref, never the pair. A host that kept the `sent` refs hashes the same raw id.
 */
function messageRawId(channel, message) {
    return `msg:${channel}:${message}`;
}
/** The raw id hashed for a sender (`refOf(userRawId(user))`): a Discord user id is global, so the application is not part of it. */
function userRawId(user) {
    return `usr:${user}`;
}
