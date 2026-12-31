/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { AttachmentFetch, DownloadSpan, HttpClient, HttpErrorCode, HttpResponse } from '../../core/cjs/index.js';
/** The Web API (`https://slack.com/api/<method>`); a file is also downloaded from `FILE_HOSTS` (`files.ts`), with the token. */
export declare const API_BASE = "https://slack.com/api";
/** A bot token shaped like Slack's (`xoxb-…`): anything else never reaches a header. */
export declare function isBotToken(token: unknown): token is string;
export type SlackMethod = 'chat.postMessage' | 'chat.update' | 'chat.delete' | 'chat.postEphemeral' | 'reactions.add';
/** The spacing lane of a call (the `HttpClient`'s `sourceId`): messages of a workspace are spaced together, acknowledgements apart. */
export type SlackLane = 'send' | 'seen' | 'answer' | 'files';
/** What a failed call was, chosen from the fixed words of Slack's `error`; the string itself is dropped. */
export type SlackFailureKind = 'TOKEN_INVALID' | 'RATE_LIMITED' | 'CHANNEL_NOT_FOUND' | 'USER_NOT_FOUND' | 'NOT_IN_CHANNEL' | 'CHANNEL_ARCHIVED' | 'MESSAGE_GONE' | 'MESSAGE_LOCKED' | 'EDIT_WINDOW_CLOSED' | 'TEXT_TOO_LONG' | 'BAD_BLOCKS' | 'NO_TEXT' | 'MISSING_SCOPE' | 'NO_PERMISSION' | 'ALREADY_MARKED' | 'FILE_GONE' | 'UNAVAILABLE' | 'OTHER';
export interface SlackFailure {
    readonly ok: false;
    /** HTTP status (0 = no answer, then `transport` says why). */
    readonly status: number;
    readonly kind: SlackFailureKind;
    readonly transport?: HttpErrorCode;
    /** The `Retry-After` header (seconds), when Slack sent one. */
    readonly retryAfterHeader?: string;
}
/** A successful call: the decoded JSON object of the answer (`ts`, `channel`…). */
export type SlackOutcome = {
    readonly ok: true;
    readonly body: Readonly<Record<string, unknown>>;
} | SlackFailure;
export interface SlackCallOptions {
    readonly lane: SlackLane;
    readonly timeoutMs?: number;
}
/** The outcome of one HTTP answer: `ok: true` with the body, or the failure it was. Never throws. */
export declare function outcomeOf(response: HttpResponse): SlackOutcome;
/** The Web API of one bot. The token is private to the instance (not enumerable, not serialised, not in any error). */
export declare class SlackApi {
    #private;
    constructor(token: string, instance: string, http: HttpClient);
    /** One POST of `payload` as JSON to `method`: the bearer header is built here and goes to the client only. */
    call(method: SlackMethod, payload: Readonly<Record<string, unknown>>, options: SlackCallOptions): Promise<SlackOutcome>;
    /** `files.info` of one file: a `GET` with the id in the query (the method ignores a JSON body). */
    fileInfo(file: string, span: DownloadSpan): Promise<SlackOutcome>;
    /** The bytes at a file address, with the token. The caller has judged `url` against `FILE_HOSTS`. */
    download(url: string, span: DownloadSpan, nowMs: number): Promise<AttachmentFetch>;
}
