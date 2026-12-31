/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { HttpClient, HttpErrorCode, HttpResponse, MultipartBody } from '../../core/cjs/index.js';
/** The one host the bot token is ever sent to (API v10). */
export declare const API_BASE = "https://discord.com/api/v10";
/** Discord asks bots for `DiscordBot ($url, $versionNumber)`; the host gives its own URL. */
export declare const USER_AGENT_SHAPE: RegExp;
export declare const DEFAULT_USER_AGENT = "DiscordBot (https://vx-conversation-core.invalid, 0.1.0)";
export declare function isBotToken(token: unknown): token is string;
/** The bot's user id, which the first part of its token spells (base64url), or null when it does not: only a mention is judged by it, never a right. */
export declare function botUserIdOf(token: string): string | null;
/** The spacing lane of a call (the `HttpClient`'s `sourceId`): messages are spaced together, acknowledgements apart. */
export type DiscordLane = 'send' | 'typing' | 'seen' | 'answer' | 'gateway' | 'file' | 'servers';
/** What a failed call was, chosen from fixed codes (`code` of Discord's JSON error, the status); the text is dropped. */
export type DiscordFailureKind = 'TOKEN_INVALID' | 'RATE_LIMITED' | 'CANNOT_DM_USER' | 'MISSING_ACCESS' | 'NO_PERMISSION' | 'FORBIDDEN' | 'CHANNEL_NOT_FOUND' | 'MESSAGE_GONE' | 'USER_NOT_FOUND' | 'INTERACTION_EXPIRED' | 'NOT_FOUND' | 'NO_TEXT' | 'BAD_PAYLOAD' | 'BAD_RECIPIENT' | 'MESSAGE_LOCKED' | 'SERVER_NOT_FOUND' | 'SERVER_FULL' | 'NOT_IN_VOICE' | 'UNAVAILABLE' | 'OTHER';
export interface DiscordFailure {
    readonly ok: false;
    /** HTTP status (0 = no answer, then `transport` says why). */
    readonly status: number;
    readonly kind: DiscordFailureKind;
    readonly transport?: HttpErrorCode;
    /** The `Retry-After` header (seconds), when Discord sent one. */
    readonly retryAfterHeader?: string;
    /** The `retry_after` of a 429 body (seconds, a float), when it had one. */
    readonly retryAfterSeconds?: number;
}
/** A successful call: the decoded JSON object of the answer (`id`, `channel_id`…), `{ items }` for a list, `{}` for an empty one. */
export type DiscordOutcome = {
    readonly ok: true;
    readonly body: Readonly<Record<string, unknown>>;
} | DiscordFailure;
/** The outcome of one HTTP answer: `ok: true` with the body, or the failure it was. Never throws. */
export declare function outcomeOf(response: HttpResponse, followup?: boolean): DiscordOutcome;
/** The REST API of one bot. The token is private to the instance (not enumerable, not serialised, not in any error). */
export declare class DiscordApi {
    #private;
    constructor(token: string, application: string, http: HttpClient, userAgent: string);
    createMessage(channel: string, payload: Readonly<Record<string, unknown>>): Promise<DiscordOutcome>;
    /** « The bot is typing » in a channel: Discord shows it for ten seconds, or until the bot's next message there. */
    typing(channel: string, timeoutMs: number): Promise<DiscordOutcome>;
    /** The bot's own reaction on a message (204; the same one again changes nothing). `emoji`: a plain emoji. */
    react(channel: string, message: string, emoji: string, timeoutMs: number): Promise<DiscordOutcome>;
    /** One message with files: the multipart body holds the payload (`payload_json`) and the files. */
    createMessageWithFiles(channel: string, multipart: MultipartBody, timeoutMs: number): Promise<DiscordOutcome>;
    /** One message of a channel the bot is in (the fresh, signed addresses of its files are only there). */
    message(channel: string, message: string, timeoutMs: number): Promise<DiscordOutcome>;
    /**
     * Where to open the Gateway, and how many Identify calls are left today (`session_start_limit`). Asked once, never retried by the HTTP client: the poll has its
     * own backoff, and a client that slept a long `Retry-After` here would outlive the host's lease on the line.
     */
    gatewayBot(): Promise<DiscordOutcome>;
    /** The application of the token (its `flags` say whether the text of the servers may be asked for). Never retried: a doubt costs less than a wait. */
    application(): Promise<DiscordOutcome>;
    /** The public `flags` of the token's own application; Discord takes the three « limited » intents and refuses any other change. */
    setApplicationFlags(flags: number): Promise<DiscordOutcome>;
    /** The bot's own user (its id is not always the application's). */
    me(): Promise<DiscordOutcome>;
    /** The servers the bot is in, 200 at most a page, after `after`. */
    servers(after?: string): Promise<DiscordOutcome>;
    server(server: string): Promise<DiscordOutcome>;
    /** The voice state of one person in a server (`NOT_IN_VOICE` when they have none). */
    voiceState(server: string, user: string): Promise<DiscordOutcome>;
    leaveServer(server: string): Promise<DiscordOutcome>;
    /** The channels of a server the bot can see. */
    salons(server: string): Promise<DiscordOutcome>;
    /** Not idempotent: a second identical call makes a second channel. */
    createSalon(server: string, payload: Readonly<Record<string, unknown>>): Promise<DiscordOutcome>;
    updateSalon(salon: string, payload: Readonly<Record<string, unknown>>): Promise<DiscordOutcome>;
    /** The first answer of an interaction that came through the Gateway (no HTTP request to answer): no bot token, the interaction's own is in the path. */
    answerInteraction(interaction: string, interactionToken: string, payload: Readonly<Record<string, unknown>>, timeoutMs: number): Promise<DiscordOutcome>;
    editMessage(channel: string, message: string, payload: Readonly<Record<string, unknown>>): Promise<DiscordOutcome>;
    deleteMessage(channel: string, message: string): Promise<DiscordOutcome>;
    /** Opens (or returns the existing) direct message channel with a user. */
    openDm(userId: string): Promise<DiscordOutcome>;
    /** A follow-up message of an interaction (`POST /webhooks/<application>/<interaction token>`): no bot token, its own deadline. */
    followup(interactionToken: string, payload: Readonly<Record<string, unknown>>, timeoutMs: number): Promise<DiscordOutcome>;
}
