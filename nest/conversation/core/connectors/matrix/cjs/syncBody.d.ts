/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { RoomFacts } from './rooms.js';
/** The only ephemeral event read: who read what (typing notices never are). */
export declare const RECEIPT_TYPE = "m.receipt";
/** The kind of the batch `poll()` returns (and the only body `parseUpdate` reads). */
export declare const BATCH_KIND = "vcc.matrix.batch/1";
/** The event types `parseUpdate` looks at; membership, encryption, join-rule and history events only steer the room facts. */
export declare const MESSAGE_TYPES: ReadonlySet<string>;
/**
 * The timeline limits a `/sync` is tried with, in order: 50 events a room, then — only when the answer is too large to read
 * (`BODY_TOO_LARGE`) — 5, then 1, each time from the SAME `since` token. A smaller limit makes the homeserver keep the newest
 * events of a room and flag it `limited`: the older ones of that window are SKIPPED, never caught up (the price of a poll that
 * recovers instead of failing forever on the same oversized answer). The first sync (priming) asks for 1: it reads no history.
 */
export declare const SYNC_TIMELINE_LIMITS: readonly number[];
/**
 * The filter of a `/sync` (sent inline: the spec accepts a JSON object as the `filter` parameter): no presence, no account
 * data, no ephemeral event but the read receipts, a timeline of at most `limit` messages, encrypted events and the state events that change the
 * facts. No lazy loading of members: the rooms' facts are read with `/members`, never from this state.
 */
export declare function syncFilter(limit: number): string;
/** The filter of a normal poll. */
export declare const SYNC_FILTER: string;
/** One message event of a joined room as `poll()` hands it on, with what the connector knew of the room then. */
export interface BatchEvent {
    readonly roomId: string;
    readonly event: unknown;
    readonly room: RoomFacts;
}
export interface MatrixBatch {
    readonly kind: typeof BATCH_KIND;
    readonly events: readonly BatchEvent[];
}
export interface JoinedRoom {
    readonly roomId: string;
    /** Message and encrypted events of the timeline, in order. */
    readonly messages: readonly unknown[];
    /** Its `m.receipt` ephemeral events, as sent (`readEventsOf` reads them). */
    readonly receipts: readonly unknown[];
    /** A membership event (timeline or state) went by: the members must be read again. */
    readonly membershipChanged: boolean;
    /** An `m.room.join_rules` or `m.room.history_visibility` state event went by: who can join or read the room changed, read its facts again. */
    readonly accessChanged: boolean;
    /** An `m.room.encryption` state event or an encrypted event went by. */
    readonly encryptionSeen: boolean;
}
export interface Invite {
    readonly roomId: string;
    readonly stripped: readonly unknown[];
}
type Raw = Record<string, unknown>;
/** The joined rooms of an answer; their messages exclude those that come before `self`'s own join event in the same batch. */
export declare function joinedRooms(json: Readonly<Raw>, self: string): JoinedRoom[];
export declare function invitesOf(json: Readonly<Raw>): Invite[];
/** The `next_batch` token, or null when the answer has none (a malformed answer: the poll fails). */
export declare function nextBatchOf(json: Readonly<Raw>): string | null;
/** The events `user` marked as read in these `m.receipt` events (`{ <event>: { "m.read": { <user>: … } } }`), nobody else's. */
export declare function readEventsOf(receipts: readonly unknown[], user: string): string[];
/** The event id of a raw event, when it has a valid one. */
export declare function eventIdOf(event: unknown): string | null;
/** The event an `m.replace` event replaces (its `m.relates_to`), or null for any other event. */
export declare function replacedEventOf(event: unknown): string | null;
/** The sender of a raw event, when it is a string. */
export declare function senderOf(event: unknown): string | null;
export {};
