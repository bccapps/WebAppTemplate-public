/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ConnectorTracer } from '../../core/cjs/index.js';
import type { BotApi } from './botApi.js';
/** Seconds Telegram holds a `getUpdates` call open when nothing comes. */
export declare const POLL_TIMEOUT_SEC = 25;
export declare const POLL_LIMIT = 100;
/** The update kinds asked for. */
export declare const ALLOWED_UPDATES: readonly ["message", "edited_message", "callback_query"];
/** Between two polls that succeeded (the long poll already waits). */
export declare const MIN_SPACING_MS = 1000;
/** A failed poll: the message IS the code. */
export declare class TelegramPollError extends Error {
    readonly code: string;
    constructor(code: string);
}
/** What the host's loop reads between polls. */
export interface PollHealth {
    readonly failures: number;
    readonly lastCode: string | null;
    /** How long to wait before the next poll. */
    readonly nextDelayMs: number;
}
/** The batch in `update_id` order, each id once, none below `offset`; entries with no usable id are dropped (never handed on unnamed). */
export declare function freshUpdates(batch: readonly unknown[], offset: number | null): unknown[];
export interface PollerOptions {
    readonly api: BotApi;
    readonly channel: string;
    readonly offset?: number | null;
    readonly tracer?: ConnectorTracer;
}
export declare class Poller {
    #private;
    constructor(options: PollerOptions);
    /** The offset of the last `getUpdates` call: every update below it is confirmed to Telegram (the host may persist it). */
    get offset(): number | null;
    /**
     * Forgets the offset (and any batch waiting to be confirmed): the next `getUpdates` carries none. For a host that found the stored offset
     * stale: after a week without updates Telegram restarts its ids at a random number, possibly below the offset, and every update would be dropped.
     * Call it between two polls, once nothing is pending (an empty poll).
     */
    resetOffset(): void;
    health(): PollHealth;
    /** One long poll; the decoded batch (an array of raw updates) or a `TelegramPollError`. Never two at once. */
    poll(): Promise<unknown[]>;
}
