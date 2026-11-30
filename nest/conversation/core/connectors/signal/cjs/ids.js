"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isInstanceLabel = exports.looksLikePhoneNumber = exports.isSignalTimestamp = exports.isPhoneNumber = void 0;
Object.defineProperty(exports, "uuidOf", { enumerable: true, get: function () { return uuidOf; } });
Object.defineProperty(exports, "userRawId", { enumerable: true, get: function () { return userRawId; } });
Object.defineProperty(exports, "messageRawId", { enumerable: true, get: function () { return messageRawId; } });
Object.defineProperty(exports, "updateRawId", { enumerable: true, get: function () { return updateRawId; } });
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// The shapes of Signal's identifiers and the raw ids the connector and the host hash (`refOf`). A person is named by their
// ACI (a UUID, `sourceUuid` in signal-cli's JSON) or, for a recipient the host typed, by a phone number in E.164 form; a
// message by its author and its send time in ms (Signal has no other message id). PERSONAL DATA: a phone number and a UUID
// identify a person: neither goes to the core, a trace or a result; the connector hands them only to the host (`reply`,
// `ExecuteOutcome.sent` holds only a send time).
const E164 = /^\+[1-9]\d{6,14}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const INSTANCE = /^[A-Za-z0-9_.:-]{1,64}$/;
const LONG_DIGIT_RUN = /\d{7,}/;
const SEPARATORS = /[\s.\-_:()+]/g;
/** A phone number in E.164 form: `+`, a non-zero digit, 6 to 14 more digits. */
const isPhoneNumber = (value) => typeof value === 'string' && E164.test(value);
Object.defineProperty(exports, "isPhoneNumber", { enumerable: true, get: function () { return isPhoneNumber; } });
/** The UUID of an account (ACI), lower case, or null when the value is not one (signal-cli writes it lower case; upper case is folded). */
function uuidOf(value) {
    if (typeof value !== 'string' || value.length !== 36)
        return null;
    const lower = value.toLowerCase();
    return UUID.test(lower) ? lower : null;
}
/** A send time (ms since the epoch): the only message id Signal has, with the author. A positive safe integer. */
const isSignalTimestamp = (value) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
Object.defineProperty(exports, "isSignalTimestamp", { enumerable: true, get: function () { return isSignalTimestamp; } });
/** True when `value` holds 7 or more digits in a row once its separators (spaces, `.`, `-`, `_`, `:`, parentheses, `+`) are removed: it looks like a phone number. */
const looksLikePhoneNumber = (value) => LONG_DIGIT_RUN.test(value.replace(SEPARATORS, ''));
Object.defineProperty(exports, "looksLikePhoneNumber", { enumerable: true, get: function () { return looksLikePhoneNumber; } });
/**
 * An instance label (the audience of the channel and the namespace of its `updateRef`s): 1-64 of `[A-Za-z0-9_.:-]` and NEVER a
 * run of 7 digits or more, separators (`.`, `-`, `_`, `:`) ignored (`33.612.345.678`), so a phone number (the daemon's account) cannot
 * slip into every `updateRef` and trace through it.
 */
const isInstanceLabel = (value) => typeof value === 'string' && INSTANCE.test(value) && !(0, exports.looksLikePhoneNumber)(value);
Object.defineProperty(exports, "isInstanceLabel", { enumerable: true, get: function () { return isInstanceLabel; } });
/** The raw id hashed for a sender (`refOf(userRawId(instance, uuid))`): the instance is part of it (one person, one chat per account). */
function userRawId(instance, uuid) {
    return `usr:${instance}:${uuid}`;
}
/**
 * The raw id the host and the connector hash for one message (`refOf(messageRawId(author, sentAt))`): `messageRef` and
 * `replyToRef` of an inbound update carry that keyed ref. The AUTHOR is part of it (a quote names its author: a timestamp alone
 * would let a person quote another's message id). A host that kept the `sent` time of a delivery hashes
 * `messageRawId(<the bot's own ACI>, <sent>)` to resolve a `replyToRef` to the card it answers.
 */
function messageRawId(authorUuid, sentAt) {
    return `msg:${authorUuid}:${String(sentAt)}`;
}
/** The raw id hashed into an `updateRef`: sender and send time, hashed so neither the UUID nor a time sits in the dedupe key. */
function updateRawId(uuid, sentAt) {
    return `upd:${uuid}:${sentAt}`;
}
