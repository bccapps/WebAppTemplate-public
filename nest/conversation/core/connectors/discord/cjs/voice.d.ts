/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { DiscordApi } from './discordApi.js';
import type { GatewayEvent } from './gateway.js';
/** Presences kept of one server, and of them all: beyond, somebody who comes in is not told, and counted. */
export declare const MAX_VOICE_PER_SERVER = 200;
export declare const MAX_VOICE_PRESENCES = 5000;
/**
 * Voice state updates sent within `VOICE_SEND_WINDOW_MS`, joins and leaves together: Discord closes a connection that sends more than 120 frames a minute, and the 20 left
 * are for the heartbeats (about 2 a minute) and the handshake.
 */
export declare const MAX_VOICE_SENDS = 100;
/** Of these, the most that are joins (leaves keep 40 at least), and the most joins of one server (one alone never takes the budget). */
export declare const MAX_VOICE_JOINS = 60;
export declare const MAX_VOICE_JOINS_PER_SERVER = 10;
/** Leaves kept to be sent later: beyond, the oldest is forgotten, and counted. */
export declare const MAX_PENDING_LEAVES = 1000;
export declare const VOICE_SEND_WINDOW_MS = 60000;
/** Somebody other than the bot, and the voice channel they are in now (null: they left voice). */
export interface VoicePresence {
    readonly server: string;
    readonly user: string;
    readonly channel: string | null;
}
/** With `VoiceAdapterCreator`, structurally the `DiscordGatewayAdapterCreator` of @discordjs/voice (no dependency on it). */
export interface VoiceAdapterMethods {
    onVoiceServerUpdate(data: unknown): void;
    onVoiceStateUpdate(data: unknown): void;
    destroy(): void;
}
export type VoiceAdapterCreator = (methods: VoiceAdapterMethods) => {
    sendPayload(payload: unknown): boolean;
    destroy(): void;
};
/** The `d` of op 4, the only thing a line sends for a host. */
export interface VoiceStateRequest {
    readonly guild_id: string;
    readonly channel_id: string | null;
    readonly self_mute: boolean;
    readonly self_deaf: boolean;
}
export interface VoiceOptions {
    readonly api: DiscordApi;
    readonly clock: () => number;
    /** Must not throw. */
    readonly onVoice: (presence: VoicePresence) => void;
    /** Sends op 4 on the connection; false when the line is down. */
    readonly send: (request: VoiceStateRequest) => boolean;
    /** A presence or a leave not kept (the bounds above). */
    readonly onDropped: () => void;
}
type Fields = Readonly<Record<string, unknown>>;
/** The op 4 of `server` that `payload` asks for, rebuilt field by field; null for anything else. */
export declare function voiceStateRequest(payload: unknown, server: string): VoiceStateRequest | null;
export declare class DiscordVoice {
    #private;
    constructor(options: VoiceOptions);
    /** Before a resume (which brings no READY): the bot's id is asked once; false when Discord did not say, and no voice state may be read yet. */
    knowBot(): Promise<boolean>;
    /** READY, a NEW session: the bot is in no channel (no leave is owed), its id, and nobody stays present in a server the bot is no longer in (the others are told again by their `GUILD_CREATE`). */
    ready(d: Fields): void;
    dispatch({ t, d }: GatewayEvent): void;
    /** One adapter a server: a new one destroys the former. */
    adapter(server: string): VoiceAdapterCreator;
    /** The session is replaced or the line closed: what the adapters joined through it is over. */
    destroyAdapters(): void;
    /** The line is ready (again): the leaves still owed go, as many as the window allows, the others when it opens. */
    flush(): void;
    /** FINAL: the line is closed. */
    stop(): void;
}
export {};
