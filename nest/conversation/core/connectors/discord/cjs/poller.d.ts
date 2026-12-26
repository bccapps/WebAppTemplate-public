/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ConnectorTracer } from '../../core/cjs/index.js';
import type { DiscordGatewayLine } from './gateway.js';
import type { GatewayBatch } from './messages.js';
/** How long one poll waits for an event when none is buffered (ms). */
export declare const POLL_WAIT_MS = 20000;
/** Events handed on by one poll (the rest stay in the line's buffer). */
export declare const MAX_EVENTS = 50;
/** Spacing of polls when all goes well (the poll itself waits). */
export declare const MIN_SPACING_MS = 250;
export interface PollHealth {
    /** Failed polls in a row (0 after a good one). */
    readonly failures: number;
    /** The fixed word of the last failure, null after a good poll. */
    readonly lastCode: string | null;
    /** How long the host waits before the next poll. */
    readonly nextDelayMs: number;
}
/** A failed poll: `code` is a fixed word (`TOKEN_INVALID`, `GATEWAY_UNREACHABLE`…), the only thing `ingestPolled` keeps. */
export declare class DiscordPollError extends Error {
    readonly code: string;
    constructor(code: string);
}
/** The wait after `failures` failed polls in a row: 5 s, 10 s, 20 s… up to 15 minutes; never 0. */
export declare function backoffMs(failures: number): number;
export declare class DiscordPoller {
    #private;
    constructor(line: Pick<DiscordGatewayLine, 'drain'>, waitMs: number, tracer?: ConnectorTracer);
    health(): PollHealth;
    poll(): Promise<GatewayBatch>;
}
