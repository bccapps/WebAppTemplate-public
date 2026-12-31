/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { DiscordApi } from './discordApi.js';
import type { GatewaySocketFactory } from './gatewayConnection.js';
import type { ServerChange } from './gatewayIntents.js';
import type { VoiceAdapterCreator, VoicePresence } from './voice.js';
/** Under this many Identify calls left for the day, the line stops asking (Discord resets the token at 0). */
export declare const MIN_IDENTIFIES_LEFT = 50;
/** A session that ends sooner than this counts as dying young (the next Identify waits longer). */
export declare const YOUNG_SESSION_MS = 60000;
/** Resumes that never became ready, in a row, before the session is given up (with the host's backoff: about 5 minutes, longer than Discord keeps one). */
export declare const MAX_RESUME_FAILURES = 6;
/** Of these, the most that may come from servers: a busy one never crowds out a direct message. */
export declare const MAX_SERVER_EVENTS = 500;
/** And the most of their text, for the same reason. */
export declare const MAX_SERVER_CHARS: number;
/** The fixed words a drain fails with. */
export type GatewayFailure = 'GATEWAY_UNREACHABLE' | 'GATEWAY_REFUSED' | 'TOKEN_INVALID' | 'INTENT_REFUSED' | 'CONTENT_REFUSED' | 'OTHER_APP' | 'SESSION_INVALID' | 'IDENTIFY_BUDGET' | 'RECONNECT_WAIT' | 'LINE_CLOSED';
export interface GatewayEvent {
    readonly t: string;
    readonly d: Readonly<Record<string, unknown>>;
}
/** `events`: oldest first. `dropped`: events (or unreadable frames) lost since the last drain. */
export type GatewayDrain = {
    readonly ok: true;
    readonly events: readonly GatewayEvent[];
    readonly dropped: number;
} | {
    readonly ok: false;
    readonly code: GatewayFailure;
};
export interface GatewayLineOptions {
    readonly token: string;
    readonly applicationId: string;
    readonly api: DiscordApi;
    readonly clock: () => number;
    /** Where to resume (`position()` of an earlier line); anything else starts a new session. */
    readonly position?: string | null;
    readonly socket?: GatewaySocketFactory;
    readonly random?: () => number;
    /** Told of each event as it arrives, before any drain (an interaction must be answered within 3 s). Must not throw. */
    readonly onEvent?: (event: GatewayEvent) => void;
    /** Given: what is written in the servers the bot is in is read too. `onChange` is told of each change as it arrives, never twice for certain nor in a batch; `onVoice` of who is in voice. Must not throw. */
    readonly servers?: {
        readonly onChange?: (change: ServerChange) => void;
        readonly onVoice?: (presence: VoicePresence) => void;
    };
}
export declare class DiscordGatewayLine {
    #private;
    constructor(options: GatewayLineOptions);
    /** What a voice library joins a channel of `server` with; null when voice is not read, the line is over, or the id is not one. */
    voiceAdapter(server: string): VoiceAdapterCreator | null;
    /**
     * Where another process may resume without losing or repeating anything, when the host is done with the first `handled` events of the last drain
     * (default: all of them); null without a session. Still answers once the line is closed.
     */
    position(handled?: number): string | null;
    /** Whether what people write in a server arrives with its text; null when servers are not read, or without a session yet. */
    readsContent(): boolean | null;
    /** At most `max` events, waiting up to `waitMs` for one; connects first when the line is down. Never throws. */
    drain(options: {
        readonly max: number;
        readonly waitMs: number;
    }): Promise<GatewayDrain>;
    /** FINAL: the connection ended (its session stays resumable), nothing drained any more (`position()` stays before what was not: a later line gets it again), waiting drains released. */
    close(): void;
}
