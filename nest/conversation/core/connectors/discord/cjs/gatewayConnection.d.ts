/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { VoiceStateRequest } from './voice.js';
/** What the line needs of a socket: the WHATWG `WebSocket` of Node (its own type is wider), or a test's double. */
export interface GatewaySocket {
    addEventListener(type: 'open' | 'message' | 'close' | 'error', listener: (event: {
        readonly data?: unknown;
        readonly code?: number;
    }) => void): void;
    send(data: string): void;
    close(code?: number): void;
}
export type GatewaySocketFactory = (url: string) => GatewaySocket;
/** A dispatched event (op 0): its name, its data, its sequence number. */
export interface GatewayDispatch {
    readonly t: string;
    readonly d: Readonly<Record<string, unknown>>;
    readonly s: number;
    /** Length of the frame it came in, UTF-16 units (what the line's buffer is bounded by). */
    readonly size: number;
}
/** Why a connection ended: Discord's close code when it gave one, an invalid session (resumable or not), or the line's own reason. */
export type GatewayEnd = {
    readonly why: 'closed';
    readonly code: number | null;
} | {
    readonly why: 'invalid';
    readonly resumable: boolean;
} | {
    readonly why: 'zombie' | 'reconnect' | 'timeout' | 'local';
};
export interface ConnectionOptions {
    readonly socket: GatewaySocketFactory;
    readonly url: string;
    /** The Identify or Resume payload, built when Hello arrives (it holds the bot token: sent, never kept). */
    readonly handshake: () => {
        readonly op: number;
        readonly d: unknown;
    };
    /** The last sequence number read of the session, for the heartbeat; null before any. */
    readonly seq: () => number | null;
    readonly onDispatch: (event: GatewayDispatch) => void;
    /** A frame that could not be read (too long, not JSON). */
    readonly onUnreadable: () => void;
    readonly onEnd: (end: GatewayEnd) => void;
    readonly random: () => number;
}
/** The close code the line ends a connection with: the session stays resumable (any code but 1000 and 1001). */
export declare const RESUMABLE_CLOSE = 4900;
/** From the opening of the socket to READY or RESUMED, ms. */
export declare const READY_TIMEOUT_MS = 20000;
/** A frame longer than this (UTF-16 units) is skipped and counted. */
export declare const MAX_FRAME_CHARS: number;
export declare class GatewayConnection {
    #private;
    constructor(options: ConnectionOptions);
    /** Opens the socket; true once READY or RESUMED came, false when the connection ended before (the cause went to `onEnd`). */
    open(): Promise<boolean>;
    /** The line saw READY or RESUMED go by. */
    markReady(): void;
    /** Asks to join or leave a voice channel (op 4), the one thing sent besides the handshake and the heartbeats; false once the connection ended. */
    voiceState(d: VoiceStateRequest): boolean;
    /** Ends the connection, once: timers cleared, the socket closed so that the session stays resumable, the cause told to the line. */
    end(cause: GatewayEnd): void;
}
