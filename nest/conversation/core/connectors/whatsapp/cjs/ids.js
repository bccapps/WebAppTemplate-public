"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isWamid = exports.isWaId = exports.isPhoneNumberId = exports.isMediaId = void 0;
Object.defineProperty(exports, "messageRawId", { enumerable: true, get: function () { return messageRawId; } });
Object.defineProperty(exports, "userRawId", { enumerable: true, get: function () { return userRawId; } });
Object.defineProperty(exports, "updateRawId", { enumerable: true, get: function () { return updateRawId; } });
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// The shapes of WhatsApp's identifiers and the raw ids the connector and the host hash (`refOf`). A phone number id (the
// business number's id in the Graph API) and a `wa_id` (the person's WhatsApp id, in practice their phone number) are digits;
// a message id is `wamid.` + base64. Everything read from a payload or given by the host is checked against these first.
// PERSONAL DATA: a `wa_id` is a phone number, and a `wamid` EMBEDS the sender's number in base64 (to be confirmed, observed on
// real ids): neither goes to the core, a trace or a result; the connector hands them only to the host (`reply`, `origin`,
// `ExecuteOutcome.sent`), which treats them like a `ChannelTarget` and keeps them out of its logs.
const PHONE_NUMBER_ID = /^\d{5,20}$/;
const WA_ID = /^\d{5,20}$/;
const WAMID = /^wamid\.[A-Za-z0-9+/=_.-]{1,300}$/;
/** A media id of the Graph API: digits only, it goes into the path of the lookup URL. */
const MEDIA_ID = /^\d{1,64}$/;
const isMediaId = (value) => typeof value === 'string' && MEDIA_ID.test(value);
Object.defineProperty(exports, "isMediaId", { enumerable: true, get: function () { return isMediaId; } });
const isPhoneNumberId = (value) => typeof value === 'string' && PHONE_NUMBER_ID.test(value);
Object.defineProperty(exports, "isPhoneNumberId", { enumerable: true, get: function () { return isPhoneNumberId; } });
/** The person's WhatsApp id: digits only (no `+`, no spaces). */
const isWaId = (value) => typeof value === 'string' && WA_ID.test(value);
Object.defineProperty(exports, "isWaId", { enumerable: true, get: function () { return isWaId; } });
const isWamid = (value) => typeof value === 'string' && WAMID.test(value);
Object.defineProperty(exports, "isWamid", { enumerable: true, get: function () { return isWamid; } });
/**
 * The raw id the host and the connector hash for the channel's own message (`refOf(messageRawId(wamid))`): the `messageRef` and
 * the `replyToRef` of an inbound update carry that keyed ref, never the id. A host that kept the `sent` refs of a delivery (the
 * `wamid`s) hashes the same raw id and so can resolve a `replyToRef` to the card it answers.
 */
function messageRawId(wamid) {
    return `msg:${wamid}`;
}
/** The raw id hashed for a sender (`refOf(userRawId(number, waId))`): the business number is part of it (one person, one chat per number). */
function userRawId(phoneNumberId, waId) {
    return `usr:${phoneNumberId}:${waId}`;
}
/** The raw id hashed into the `updateRef` of a message: the `wamid` itself would put the sender's number (base64) in the dedupe key. */
function updateRawId(wamid) {
    return `upd:${wamid}`;
}
