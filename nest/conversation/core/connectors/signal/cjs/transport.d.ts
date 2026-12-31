/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * Why nothing was exchanged or the exchange is unknown. `UNREACHABLE`: could not connect (nothing was written).
 * `UNSAFE_ENDPOINT`: the endpoint failed the safety checks (a socket other users can write to). `TIMEOUT` / `DISCONNECTED`: the
 * request was written and no answer came (the outcome is UNKNOWN).
 */
export type TransportCode = 'UNREACHABLE' | 'UNSAFE_ENDPOINT' | 'TIMEOUT' | 'DISCONNECTED';
export interface CallRequest {
    readonly method: string;
    readonly params: Readonly<Record<string, unknown>>;
    /** A hard deadline for the whole exchange, ms. */
    readonly timeoutMs: number;
    /** The answer of THIS request may be a line this long (bytes), above the transport's usual bound (`getAttachment`). Never applies to a notification. */
    readonly maxReplyBytes?: number;
}
/** The response line of the request, as text (the connector parses and bounds it), or why there is none. */
export type CallReply = {
    readonly ok: true;
    readonly line: string;
} | {
    readonly ok: false;
    readonly code: TransportCode;
};
export interface DrainOptions {
    /** At most this many lines are returned; the rest stay buffered. */
    readonly maxLines: number;
    /** When nothing is buffered, wait up to this long (ms) for a notification before returning an empty batch (long poll); 0 = do not wait. */
    readonly waitMs: number;
}
/**
 * `lines`: notification lines, oldest first, each at most the transport's line bound. `dropped`: lines (or oversize ones) lost
 * since the last drain because the transport's buffer was full or a line was too long: a backlog flood is counted, never blocks.
 */
export type DrainResult = {
    readonly ok: true;
    readonly lines: readonly string[];
    readonly dropped: number;
} | {
    readonly ok: false;
    readonly code: 'UNREACHABLE' | 'UNSAFE_ENDPOINT';
};
export interface SignalTransport {
    call(request: CallRequest): Promise<CallReply>;
    drain(options: DrainOptions): Promise<DrainResult>;
}
/** True for an object that has the two operations (a host's own transport is checked at construction, not trusted). */
export declare function isSignalTransport(value: unknown): value is SignalTransport;
