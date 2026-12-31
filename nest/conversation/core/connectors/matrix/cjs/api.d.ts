/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { AttachmentFetch, DownloadSpan, HttpClient, HttpErrorCode, HttpMethod, HttpResponse } from '../../core/cjs/index.js';
/** A token that can sit in a header: visible ASCII, no blank, no line break (anything else never reaches a request). */
export declare function isAccessToken(token: unknown): token is string;
/** The spacing lane of a call (`HttpRequest.sourceId`): the long poll apart from sends and room look-ups. */
export type MatrixLane = 'sync' | 'send' | 'room';
export interface MatrixCall {
    readonly method: HttpMethod;
    /** Path under the homeserver, `/_matrix/client/v3/…`, every variable segment already `encodeURIComponent`-ed. */
    readonly path: string;
    readonly query?: Readonly<Record<string, string>>;
    readonly body?: unknown;
    readonly lane: MatrixLane;
    /** Whether repeating the call is harmless (`HttpRequest.idempotent`): a `PUT …/{txnId}` is, by the spec. */
    readonly idempotent: boolean;
    readonly timeoutMs?: number;
    readonly maxBodyBytes?: number;
}
export interface MatrixFailure {
    readonly ok: false;
    /** HTTP status; 0 = no answer (`transport` says why). */
    readonly status: number;
    /** The spec's `errcode` (`M_FORBIDDEN`…) when it has the spec's shape; never the `error` text. */
    readonly errcode: string | null;
    readonly transport?: HttpErrorCode;
    /** `retry_after_ms` of the body (deprecated by the spec in favour of `Retry-After`), bounded. */
    readonly retryAfterMs?: number;
    readonly retryAfterHeader?: string;
}
export type MatrixOutcome = {
    readonly ok: true;
    readonly status: number;
    readonly json: Readonly<Record<string, unknown>>;
} | MatrixFailure;
/** One HTTP answer as an outcome: 2xx with a JSON object, or the failure it was. Never throws. */
export declare function outcomeOf(response: HttpResponse): MatrixOutcome;
/** The API of one bot account on one homeserver. The token is private (not enumerable, not serialised, in no error). */
export declare class MatrixApi {
    #private;
    constructor(base: string, token: string, http: HttpClient, source: string);
    /** One call; the URL never carries the token (it goes in the header), whatever `query` says. */
    call(call: MatrixCall): Promise<MatrixOutcome>;
    /** The bytes at a path of the homeserver, with the token: same client, same guard, no redirect followed. */
    download(path: string, span: DownloadSpan, nowMs: number): Promise<AttachmentFetch>;
}
/** A path segment (room id, event id, event type, txn id) made safe for a URL path. */
export declare const seg: (value: string) => string;
