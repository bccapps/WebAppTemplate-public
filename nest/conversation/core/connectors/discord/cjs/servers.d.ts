/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { Redactor } from '../../core/cjs/index.js';
import type { DiscordApi } from './discordApi.js';
/** What the bot may do in a salon: view, send, embed, attach, read back. */
export declare const SALON_ACCESS: number;
/** What the bot may do in a voice channel: view, join, speak. */
export declare const VOICE_ACCESS: number;
/** The permissions to ask for in the invitation of a bot that opens salons: the above and `MANAGE_CHANNELS`, never `MANAGE_ROLES` nor `ADMINISTRATOR`. */
export declare const SERVER_PERMISSIONS: number;
/** Channels a category holds at most. */
export declare const MAX_SALONS_PER_CATEGORY = 50;
export declare const MAX_SALON_NAME = 100;
export declare const MAX_SALON_TOPIC = 1024;
export interface DiscordServer {
    readonly id: string;
    readonly name: string;
    readonly ownerId: string;
}
export interface DiscordSalon {
    readonly id: string;
    readonly name: string;
    readonly kind: 'text' | 'voice' | 'category' | 'other';
    readonly parentId: string | null;
}
export interface SalonSpec {
    readonly kind: 'text' | 'voice' | 'category';
    readonly name: string;
    /** Not for a voice channel (left out). */
    readonly topic?: string;
    readonly parentId?: string;
}
export interface SalonChange {
    readonly name?: string;
    readonly topic?: string;
    readonly parentId?: string;
}
export type ServersOutcome<T> = {
    readonly ok: true;
    readonly value: T;
} | {
    readonly ok: false;
    readonly code: string;
    readonly retryAfterMs?: number;
};
/** A name as Discord keeps it for a text channel: lower case, words joined by `-`, no punctuation, 100 characters at most; `fallback` when nothing is left. */
export declare function salonNameOf(label: string, fallback?: string): string;
/** The name of a voice channel, which keeps its case and spaces: one line, 100 characters at most; `fallback` when nothing is left. */
export declare function voiceNameOf(label: string, fallback?: string): string;
export declare class DiscordServers {
    #private;
    constructor(api: DiscordApi, redact: Redactor, clock: () => number);
    /** The servers the bot is in, by id (1000 at most). */
    list(): Promise<ServersOutcome<string[]>>;
    /** A server and the user who owns it now. */
    get(server: string): Promise<ServersOutcome<DiscordServer>>;
    /** The channels the bot sees in a server (a channel it cannot see is not there: absent does not prove deleted). */
    salons(server: string): Promise<ServersOutcome<DiscordSalon[]>>;
    /**
     * The voice channel a person is in now, or null when Discord says they are in none (`Unknown Voice State`); any other answer is a failure, never « not there ». What a line
     * that resumed did not hear.
     */
    voiceOf(server: string, user: string): Promise<ServersOutcome<string | null>>;
    /** A channel seen by the owner of the server, its administrators and the bot. A second call makes a second one. */
    create(server: string, spec: SalonSpec): Promise<ServersOutcome<DiscordSalon>>;
    /** Renames a channel, changes its topic, or moves it to another category. Who sees it does not change. */
    update(salon: string, change: SalonChange): Promise<ServersOutcome<DiscordSalon>>;
    /** The bot leaves; a server it is no longer in is left. */
    leave(server: string): Promise<ServersOutcome<null>>;
}
