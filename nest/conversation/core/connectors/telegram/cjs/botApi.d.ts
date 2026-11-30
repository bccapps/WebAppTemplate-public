/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { HttpClient, HttpErrorCode, HttpResponse } from '../../core/cjs/index.js';
/** A token shaped like the Bot API's (`<bot id>:<secret>`): anything else never reaches a URL. */
export declare function isBotToken(token: unknown): token is string;
/** The public bot id of a token (the part before the colon): not secret, the `instance` of the connector. */
export declare function botIdOf(token: string): string | null;
export type BotApiMethod = 'getUpdates' | 'sendMessage' | 'editMessageText' | 'editMessageReplyMarkup' | 'deleteMessage' | 'answerCallbackQuery' | 'setWebhook' | 'deleteWebhook' | 'getMe' | 'getFile' | 'sendDocument' | 'sendPhoto' | 'sendVoice';
/** The spacing lane of a call (the `HttpClient`'s `sourceId`): sends of a bot (files included) are spaced together, a long poll and a file download apart. */
export type BotLane = 'poll' | 'send' | 'answer' | 'admin' | 'file';
/** What a failed call was, chosen from fixed words of Telegram's `description`; the text itself is dropped. */
export type BotFailureKind = 'TOKEN_INVALID' | 'WEBHOOK_SET' | 'RATE_LIMITED' | 'BOT_BLOCKED' | 'NOT_MODIFIED' | 'MESSAGE_GONE' | 'CANNOT_DELETE' | 'CHAT_NOT_FOUND' | 'CHAT_MIGRATED' | 'BAD_MARKUP' | 'BAD_KEYBOARD' | 'TEXT_TOO_LONG' | 'QUERY_EXPIRED' | 'FILE_TOO_BIG' | 'BAD_FILE_REF' | 'BAD_FILE' | 'OTHER';
export interface BotFailure {
    readonly ok: false;
    /** HTTP status (0 = no answer, then `transport` says why). */
    readonly status: number;
    readonly kind: BotFailureKind;
    readonly transport?: HttpErrorCode;
    /** `parameters.retry_after` of a 429, seconds. */
    readonly retryAfterSec?: number;
    /** The `Retry-After` header, when Telegram sent one. */
    readonly retryAfterHeader?: string;
}
export type BotOutcome = {
    readonly ok: true;
    readonly result: unknown;
} | BotFailure;
export interface BotCallOptions {
    readonly lane: BotLane;
    readonly timeoutMs?: number;
}
/** The outcome of one HTTP answer: `ok: true` with the `result`, or the failure it was. Never throws. */
export declare function outcomeOf(response: HttpResponse): BotOutcome;
/** What a file download was: the bytes, or why not (a status and/or a transport code, never a body, a URL or a token). */
export type DownloadOutcome = {
    readonly ok: true;
    readonly bytes: Uint8Array;
} | {
    readonly ok: false;
    readonly reason: 'BAD_PATH' | 'NO_BYTES' | 'HTTP';
    readonly status: number;
    readonly transport?: HttpErrorCode;
    readonly retryAfterHeader?: string;
};
/** One multipart upload: the whole body (built by `uploads.ts`) and the boundary its `Content-Type` names. */
export interface MultipartBody {
    readonly boundary: string;
    readonly bytes: Uint8Array;
}
/** The Bot API of one bot. The token is private to the instance (not enumerable, not serialised, not in any error). */
export declare class BotApi {
    #private;
    readonly instance: string;
    constructor(token: string, http: HttpClient);
    /** One POST of `payload` as JSON to `method`: the URL (token inside) is built here and goes to the client only. */
    call(method: BotApiMethod, payload: Readonly<Record<string, unknown>>, options: BotCallOptions): Promise<BotOutcome>;
    /** One multipart POST (a file upload) to `method`; never retried by an adapter that honours `idempotent`. */
    upload(method: BotApiMethod, body: MultipartBody, options: BotCallOptions): Promise<BotOutcome>;
    /**
     * The bytes of a file at `filePath` (from `getFile`), at most `maxBytes`: the URL is `https://api.telegram.org/file/bot<token>/<path>`
     * built here, the path checked against a strict shape first and the finished URL against the API host and the exact
     * expected path (a `file_path` can never move the request to another host or another endpoint). The token is in that URL: it
     * goes to the client only, and a failure is a status and a code. `signal`: the caller's cancellation, handed to the client (a caller
     * that gives up on the download aborts it, and the client stops reading).
     */
    download(filePath: string, options: {
        readonly maxBytes: number;
        readonly timeoutMs: number;
        readonly signal?: AbortSignal;
    }): Promise<DownloadOutcome>;
}
