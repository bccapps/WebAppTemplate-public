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
/** `DIRECT_MESSAGES` (1 << 12): not privileged; the content of a direct message with the bot is readable without `MESSAGE_CONTENT`. */
export declare const GATEWAY_INTENTS: number;
/** `DIRECT_MESSAGES`, `GUILDS` (1 << 0) and `GUILD_MESSAGES` (1 << 9): none is privileged. */
export declare const SERVER_INTENTS: number;
/** `GUILD_VOICE_STATES` (1 << 7): not privileged; asked for only with `servers.onVoice`. */
export declare const VOICE_INTENT: number;
/** `MESSAGE_CONTENT` (1 << 15): privileged. */
export declare const CONTENT_INTENT: number;
/** How often a session that does not carry what the line wants is looked at again (the text of the servers may have been allowed since). */
export declare const RENEW_CHECK_MS: number;
/**
 * Something changed in a server: it is there (joined, renamed, another owner), it is gone for the bot, or one of its channels was deleted. `owner`: the user id of its owner as this
 * event says it, null when it does not (a hint: `DiscordServers.get` is what is acted upon).
 */
export type ServerChange = {
    readonly kind: 'present';
    readonly server: string;
    readonly owner: string | null;
} | {
    readonly kind: 'gone';
    readonly server: string;
} | {
    readonly kind: 'salon_deleted';
    readonly server: string;
    readonly salon: string;
};
/** Whether an application's `flags` allow `MESSAGE_CONTENT`; null when Discord did not say. */
export declare function contentAllowed(flags: unknown): boolean | null;
/** Whether a session asked with `intents` carries all of `wanted`. */
export declare const covers: (intents: number, wanted: number) => boolean;
/** What a server event says changed, or null (another event, an outage: the server is still the bot's, a malformed one). */
export declare function serverChangeOf({ t, d }: GatewayEvent): ServerChange | null;
/** What one line asks its sessions to carry. */
export declare class SessionIntents {
    #private;
    /** What the last Identify asked for. */
    asked: number;
    constructor(api: DiscordApi, clock: () => number, servers: boolean, voice?: boolean);
    /** Before an Identify. A doubt (Discord did not say) asks for the text: a refusal is told apart and costs one connection. */
    choose(): Promise<void>;
    /** Whether a session that carries `intents` should be replaced by a new one, now. */
    outgrown(intents: number): Promise<boolean>;
    /** True when a close code refuses the text of the servers, which the next Identify then does without. */
    refusedBy(code: number): boolean;
}
