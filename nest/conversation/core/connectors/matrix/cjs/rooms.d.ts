/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { MatrixApi, MatrixFailure } from './api.js';
export interface RoomFacts {
    readonly direct: boolean;
    readonly encrypted: boolean;
    /** The other member of a direct room. PERSONAL DATA: never traced. */
    readonly peer?: string;
    /** The members could not be read (a failure that is about THAT room): treated as not direct, but the bot is not made to leave. */
    readonly unreadable?: boolean;
}
/** Rooms remembered at most; the oldest is forgotten beyond (it is read again when it speaks). */
export declare const MAX_ROOMS = 5000;
/**
 * How long a room whose members cannot be read (403, 404, another 4xx, an oversized answer: all about THAT room) stays « not
 * direct » before it is read again: 5 minutes, so a poisoned room costs one read per 5 minutes and never blocks the others.
 */
export declare const UNREADABLE_TTL_MS: number;
type Raw = Record<string, unknown>;
/** The members that count (joined or invited) of a `/members` answer. */
export declare function activeMembers(json: Readonly<Raw>): Set<string>;
/**
 * Direct = exactly two members that count, the bot one of them; the peer is the other, and (`allowedServers` given) of an
 * allowed server: an accomplice on an allowed server cannot invite the bot, then an outsider, and leave.
 */
export declare function directOf(members: ReadonlySet<string>, self: string, allowedServers?: ReadonlySet<string>): Pick<RoomFacts, 'direct' | 'peer'>;
/** True when a room's access is that of a private conversation: a closed join rule and a history only its members read. Anything else, unknown included, is not. */
export declare function isClosedAccess(joinRule: unknown, historyVisibility: unknown): boolean;
/** True for one stripped / timeline state event that turns encryption on. */
export declare function isEncryptionEvent(event: unknown): boolean;
export type InviteDecision = {
    readonly action: 'join';
} | {
    readonly action: 'reject';
    readonly code: 'INVITE_NOT_DIRECT' | 'INVITE_ENCRYPTED' | 'INVITE_SERVER_REFUSED' | 'INVITE_MALFORMED';
} | {
    readonly action: 'wait';
};
export interface InvitePolicy {
    readonly self: string;
    readonly autoJoin: 'direct' | 'never';
    /** Lower-case server names a person may invite the bot from; absent = any. */
    readonly allowedServers?: ReadonlySet<string>;
}
/**
 * What to do with an invite (`rooms.invite[id].invite_state.events`, stripped state): join a DIRECT invite (`is_direct` on the
 * bot's member event, sent by a person of an allowed server) of an UNENCRYPTED room; reject the others with a fixed code
 * (`autoJoin: 'never'` leaves every invite to the host). Stripped state is the inviter's word: the room is checked again
 * (membership, encryption) once joined, before anything is read or sent.
 */
export declare function inviteDecision(stripped: readonly unknown[], policy: InvitePolicy): InviteDecision;
/**
 * A failure that is about THAT room, not about the account or the server: a 4xx other than a refused token, a rate limit, a
 * time-out or a consent request, or an answer too large to read (`BODY_TOO_LARGE`, which the core classes as transient but which
 * a retry never cures). Every other failure (no answer, 429, 5xx, token refused, address refused) stops the poll or the send.
 */
export declare function isRoomScoped(failure: MatrixFailure): boolean;
/** The rooms the connector has looked at: facts read once, forgotten on a membership change. */
export declare class RoomDirectory {
    #private;
    constructor(api: MatrixApi, self: string, now?: () => number, allowedServers?: ReadonlySet<string>);
    /** A membership event of the room went by: read its members again next time. */
    forget(roomId: string): void;
    markEncrypted(roomId: string): void;
    /**
     * The facts of a room: the cache when it holds them (poll side), else read from the homeserver. A failure that is about THAT
     * room (`isRoomScoped`: the bot is not in it, an oversized member list…) is a fact, « not direct, unreadable », kept for
     * `UNREADABLE_TTL_MS`. Any other failure (no answer, rate limit, 5xx, token refused, address refused) comes back as the
     * failure and nothing is cached.
     */
    factsOf(roomId: string): Promise<RoomFacts | MatrixFailure>;
    /** The facts read from the homeserver NOW (one `/members` GET, bypassing the cache; the cache is refreshed): what a send checks. */
    freshFactsOf(roomId: string): Promise<RoomFacts | MatrixFailure>;
}
export {};
