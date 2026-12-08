/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ConnectorTracer } from '../../core/cjs/index.js';
import { SignalAccountGuard } from './accountGuard.js';
import type { SignalTransport } from './transport.js';
import { BATCH_KIND } from './updates.js';
/** How long one poll waits for a message when none is buffered (ms). */
export declare const POLL_WAIT_MS = 20000;
/** A line longer than this (UTF-16 units) is skipped whatever the transport allowed. */
export declare const MAX_LINE_CHARS: number;
/** Spacing of polls when all goes well (the poll itself waits, this only avoids a tight loop on a transport that does not). */
export declare const MIN_SPACING_MS = 250;
/** The batch of one poll: the decoded notifications, how many lines could not be read, how many the transport lost. */
export interface SignalBatch {
    readonly kind: typeof BATCH_KIND;
    readonly notifications: readonly unknown[];
    readonly skipped: number;
    readonly dropped: number;
}
/** The fixed word of the daemon speaking as another account than the configured one (a poll issue, a send refusal). */
export declare const ACCOUNT_MISMATCH = "ACCOUNT_MISMATCH";
export interface PollHealth {
    /** Failed polls in a row (0 after a good one). */
    readonly failures: number;
    /** The fixed word of the last failure; with no failure, the standing non-fatal issue (`ACCOUNT_MISMATCH`: the poll works, an operator must act); else null. */
    readonly lastCode: string | null;
    /** How long the host waits before the next poll. */
    readonly nextDelayMs: number;
}
/** A failed poll: `code` is a fixed word (`DAEMON_UNREACHABLE`, `ENDPOINT_UNSAFE`, `POLL_BUSY`), the only thing `ingestPolled` keeps. */
export declare class SignalPollError extends Error {
    readonly code: string;
    constructor(code: string);
}
export interface PollerOptions {
    readonly transport: SignalTransport;
    readonly channel: string;
    readonly waitMs: number;
    /** The configured account (E.164): a notification naming another account is dropped and counted, and raises `guard`. Never written out. */
    readonly expectedAccount?: string;
    /** Where the account mismatch is remembered (shared with the sending side of the account). */
    readonly guard: SignalAccountGuard;
    readonly tracer?: ConnectorTracer;
}
/** Decodes the lines: the parsed notifications, and how many could not be read (not JSON, too long, not an object). */
export declare function decodeLines(lines: readonly string[]): {
    notifications: unknown[];
    skipped: number;
};
export declare class SignalPoller {
    #private;
    constructor(options: PollerOptions);
    health(): PollHealth;
    /** Notifications dropped for naming another account than the expected one, since construction. */
    accountMismatches(): number;
    poll(): Promise<SignalBatch>;
}
