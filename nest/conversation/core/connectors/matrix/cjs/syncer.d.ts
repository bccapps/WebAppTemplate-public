/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ConnectorTracer, Redactor } from '../../core/cjs/index.js';
import type { MatrixApi } from './api.js';
import { RecentSet } from './recent.js';
import type { InvitePolicy, RoomDirectory } from './rooms.js';
import type { MatrixBatch } from './syncBody.js';
/** Milliseconds the homeserver holds a `/sync` open when nothing comes. */
export declare const SYNC_TIMEOUT_MS = 25000;
/** Between two polls that succeeded (the long poll already waits). */
export declare const MIN_SPACING_MS = 1000;
/**
 * Invites joined per poll: the others of that poll are neither joined nor rejected (they stay pending on the homeserver, the
 * host or the person can invite again), so a flood of invites cannot make one poll join, then read, an unbounded number of rooms.
 */
export declare const MAX_JOINS_PER_POLL = 10;
/** A failed poll: the message IS the code. */
export declare class MatrixPollError extends Error {
    readonly code: string;
    constructor(code: string);
}
export interface PollHealth {
    readonly failures: number;
    readonly lastCode: string | null;
    readonly nextDelayMs: number;
}
/** The fixed texts of the host (translated by it) the connector shows a person when it refuses a room. */
export interface MatrixNotices {
    /** Why an encrypted room is refused (invite rejected with it as reason; in a joined room, posted once before leaving). */
    readonly encrypted?: string;
    /** Why a group room is refused (the reason of the rejection of an invite, or of the bot leaving a joined room that stopped being direct). */
    readonly notDirect?: string;
}
export interface SyncerOptions {
    readonly api: MatrixApi;
    readonly rooms: RoomDirectory;
    readonly channel: string;
    readonly since: string | null;
    readonly invites: InvitePolicy;
    /** The ids of the events this connector sent (shared with the sender): an edit of one of them by a person is dropped. */
    readonly own: RecentSet;
    readonly notices: MatrixNotices;
    readonly redactor: Redactor;
    readonly now: () => number;
    readonly tracer?: ConnectorTracer;
}
export declare class Syncer {
    #private;
    constructor(options: SyncerOptions);
    /** The token of the last `/sync` started: every batch before it was handed on (the host may persist it). */
    get since(): string | null;
    health(): PollHealth;
    poll(): Promise<MatrixBatch>;
}
