/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { HttpClient } from '../../core/cjs/index.js';
import type { DiscordFailure } from './discordApi.js';
export interface DiscordApplication {
    readonly id: string;
    readonly name: string;
    /**
     * The Discord account that created it; null for a team's application (nobody in particular). `name` is its unique handle (« @name », `name#1234` for an account that still has
     * a number), never the display name: anybody may take somebody else's, and this name is what a person is asked to recognise as theirs.
     */
    readonly owner: {
        readonly id: string;
        readonly name: string;
    } | null;
    /** « Public Bot »: anybody may invite it. Null when Discord did not say. */
    readonly botPublic: boolean | null;
    /** Whether the text written in the servers may be asked for. Null when Discord did not say. */
    readonly content: boolean | null;
}
export type ApplicationOutcome = {
    readonly ok: true;
    readonly application: DiscordApplication;
} | DiscordFailure;
export interface ApplicationOptions {
    /** `DiscordBot (<url>, <version>)`; the connector's own by default. */
    readonly userAgent?: string;
}
/** The application a bot token opens. Throws for a string that is not a token (`isBotToken` first); any refusal of Discord's is an outcome (`TOKEN_INVALID`: it opens nothing any more). */
export declare function readApplication(token: string, http: HttpClient, options?: ApplicationOptions): Promise<ApplicationOutcome>;
/**
 * Turns « Message Content Intent » on for the application of the token, its other flags untouched; nothing is written when it is on already or when Discord did not say what is set.
 * The outcome is the application as it is afterwards. Discord refuses it to an application in a hundred servers or more: its owner asks Discord for it.
 */
export declare function allowMessageContent(token: string, http: HttpClient, options?: ApplicationOptions): Promise<ApplicationOutcome>;
