"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isTs = exports.isFileId = exports.isAddress = exports.isUserId = exports.isChannelId = exports.isTeamId = void 0;
Object.defineProperty(exports, "sentRefOf", { enumerable: true, get: function () { return sentRefOf; } });
Object.defineProperty(exports, "parseSentRef", { enumerable: true, get: function () { return parseSentRef; } });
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
// The shapes of Slack's identifiers and the raw ids the connector and the host hash (`refOf`). A Slack id is upper-case letters
// and digits led by a letter that names its kind (`T` / `E` workspace or organisation, `C` / `G` / `D` conversation, `U` / `W`
// user); `ts` is `<seconds>.<microseconds>` (10 + 6 digits), the id of a message inside its conversation. Everything read from a
// payload or given by the host is checked against these before it reaches a request, a ref or a result.
const TEAM = /^[TE][A-Z0-9]{2,31}$/;
const CHANNEL = /^[CGD][A-Z0-9]{2,31}$/;
const USER = /^[UW][A-Z0-9]{2,31}$/;
const TS = /^\d{10}\.\d{6}$/;
const FILE = /^F[A-Z0-9]{2,31}$/;
const SENT_REF = /^([CGD][A-Z0-9]{2,31}):(\d{10}\.\d{6})$/;
const isTeamId = (value) => typeof value === 'string' && TEAM.test(value);
Object.defineProperty(exports, "isTeamId", { enumerable: true, get: function () { return isTeamId; } });
/** A conversation id (`C…` channel, `G…` private channel, `D…` direct message). */
const isChannelId = (value) => typeof value === 'string' && CHANNEL.test(value);
Object.defineProperty(exports, "isChannelId", { enumerable: true, get: function () { return isChannelId; } });
const isUserId = (value) => typeof value === 'string' && USER.test(value);
Object.defineProperty(exports, "isUserId", { enumerable: true, get: function () { return isUserId; } });
/** A where-to-send address: a conversation, or a user (Slack opens the direct message). */
const isAddress = (value) => (0, exports.isChannelId)(value) || (0, exports.isUserId)(value);
Object.defineProperty(exports, "isAddress", { enumerable: true, get: function () { return isAddress; } });
/** A file id (`F…`). */
const isFileId = (value) => typeof value === 'string' && FILE.test(value);
Object.defineProperty(exports, "isFileId", { enumerable: true, get: function () { return isFileId; } });
const isTs = (value) => typeof value === 'string' && TS.test(value);
Object.defineProperty(exports, "isTs", { enumerable: true, get: function () { return isTs; } });
/**
 * The channel ref of a message the connector sent (`ExecuteOutcome.sent`, what `edit` and `delete` take): `<conversation>:<ts>`.
 * The conversation is the one Slack answered with (a direct message is `D…`, even when the address was a user id), because
 * `chat.update` and `chat.delete` need it.
 */
function sentRefOf(channel, ts) {
    return `${channel}:${ts}`;
}
/** The conversation and the `ts` of a sent ref, or null when it is not the form `sentRefOf` writes. */
function parseSentRef(ref) {
    const match = SENT_REF.exec(ref);
    return match === null ? null : { channel: match[1] ?? '', ts: match[2] ?? '' };
}
/**
 * The raw id the host and the connector hash for the channel's own message (`refOf(messageRawId(channel, ts))`): the `messageRef`
 * and the `replyToRef` of an inbound update carry that keyed ref, never the pair. A host that kept the `sent` refs of a delivery
 * hashes the same raw id (`messageRawId` of the ref's two parts) and so can resolve a `replyToRef` to the card it answers.
 */
function messageRawId(channel, ts) {
    return `msg:${channel}:${ts}`;
}
/** The raw id hashed for a sender (`refOf(userRawId(team, user))`): the workspace is part of it (a user id is only unique per workspace). */
function userRawId(team, user) {
    return `usr:${team}:${user}`;
}
