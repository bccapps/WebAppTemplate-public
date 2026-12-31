/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { AttachmentFetch, DeliveryResult, DownloadSpan, HttpClient, HttpResponse } from '../../core/cjs/index.js';
/** The one host of the API calls; a media is also downloaded from `FILE_HOSTS` (`files.ts`), with the token. */
export declare const API_HOST = "https://graph.facebook.com";
export declare const isAccessToken: (token: unknown) => token is string;
export declare const isApiVersion: (version: unknown) => version is string;
/** The spacing lane of a call (the `HttpClient`'s `sourceId`): messages are spaced together, acknowledgements apart. */
export type Lane = 'send' | 'answer' | 'files';
/** A sent message: the `wamid` WhatsApp gave it (null when the answer names none), or the failure. */
export type CallOutcome = {
    readonly ok: true;
    readonly wamid: string | null;
} | {
    readonly ok: false;
    readonly result: DeliveryResult;
};
/** What the Graph API says of a media: its fields, or the refusal of the fetch. */
export type MediaOutcome = {
    readonly ok: true;
    readonly media: Readonly<Record<string, unknown>>;
} | Extract<AttachmentFetch, {
    ok: false;
}>;
/**
 * A 2xx answer is a success even when its body is unreadable: `POST /messages` is not idempotent, and a retry of a message
 * that was accepted would send it twice. The id is kept only when it has the shape of a `wamid`.
 */
export declare function wamidOf(response: HttpResponse): string | null;
/**
 * A 2xx is a send; a timeout or a lost connection is `transient/SEND_UNCONFIRMED` (the non-idempotent POST may have been accepted:
 * a relaunch can duplicate the message); anything else is classified by `failureResult`.
 */
export declare function outcomeOf(response: HttpResponse, nowMs: number): CallOutcome;
/** The messages endpoint of one business number. The token is private to the instance (not enumerable, not serialised, not in any error). */
export declare class WhatsAppApi {
    #private;
    constructor(token: string, instance: string, version: string, http: HttpClient, clock: () => number);
    /** One POST of `payload` as JSON to `/<version>/<number>/messages` (never retried by the client: it sends a message). */
    post(payload: Readonly<Record<string, unknown>>, lane: Lane, timeoutMs?: number): Promise<CallOutcome>;
    /** `GET /<version>/<media-id>?phone_number_id=<number>`: refused by Meta when the media is not of this number. */
    media(id: string, span: DownloadSpan): Promise<MediaOutcome>;
    /** The bytes at a media address, with the token. The caller has judged `url` against `FILE_HOSTS`. */
    download(url: string, span: DownloadSpan): Promise<AttachmentFetch>;
}
