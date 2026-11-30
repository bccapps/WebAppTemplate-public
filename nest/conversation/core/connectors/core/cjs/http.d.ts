import type { LookupFunction } from 'node:net';
import type { AddressGuard } from './netGuard.js';
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
/** The only failure words an `HttpResponse.error` may carry. */
export declare const HTTP_ERROR_CODES: readonly ["TIMEOUT", "NETWORK", "ADDRESS_REFUSED", "REDIRECT_REFUSED", "INVALID_URL", "HTTPS_REQUIRED", "CREDENTIALS_IN_URL", "BODY_TOO_LARGE"];
export type HttpErrorCode = (typeof HTTP_ERROR_CODES)[number];
/** True for one of the known codes: a host client's free-text error (it may quote the URL, so the token) is not one. */
export declare function isHttpErrorCode(value: unknown): value is HttpErrorCode;
export interface HttpRequest {
    readonly method: HttpMethod;
    /** May carry a channel token (Bot API): never logged, never echoed. */
    readonly url: string;
    readonly headers?: Readonly<Record<string, string>>;
    readonly body?: string;
    /** Hard deadline of the exchange, ms (default 10 000). */
    readonly timeoutMs?: number;
    /** Bytes of the response body kept (default 1 MiB); beyond, `BODY_TOO_LARGE`. */
    readonly maxBodyBytes?: number;
    /** The source the call is spaced and counted under (`throttledFetch`'s `sourceId`): a channel and an instance, never a token. */
    readonly sourceId: string;
    /**
     * Whether repeating this exact request is harmless. `false`: an adapter (`throttledFetch`) MUST NOT retry it (a second
     * `sendMessage` is a second message). `true`: it may retry (a poll, an edit to the same text, a delete). Absent: by
     * method (`isRetryableRequest`: GET, PUT and DELETE retry; POST and PATCH do not).
     */
    readonly idempotent?: boolean;
}
/** `status` 0 with `error` when no HTTP answer came back. Header names lower-cased. */
export interface HttpResponse {
    readonly status: number;
    readonly body: string;
    readonly headers: Readonly<Record<string, string>>;
    readonly error?: HttpErrorCode;
}
/** The port. Implementations never throw and never follow a redirect on their own. */
export interface HttpClient {
    request(request: HttpRequest): Promise<HttpResponse>;
}
/** Whether a transport-level retry of `request` is allowed: its `idempotent` hint, else GET / PUT / DELETE yes, POST / PATCH no. */
export declare function isRetryableRequest(request: HttpRequest): boolean;
/** A failed exchange. */
export declare function httpFailure(error: HttpErrorCode): HttpResponse;
/**
 * Any client made safe: whatever it throws becomes `NETWORK` (a host adapter cannot break a delivery), and an `error` that
 * is not one of `HTTP_ERROR_CODES` is replaced by `NETWORK` (an adapter may put the error text, URL included, there).
 */
export declare function safeHttpClient(client: HttpClient): HttpClient;
/**
 * The default client over `fetch`, for hosts outside VX (a VX app injects its `throttledFetch` adapter): one exchange,
 * no redirect followed (a 3xx comes back as it is), bounded body, codes only. For a channel's FIXED API host (a
 * connector's own endpoint); a URL a user supplied goes through `guardedHttpClient`.
 */
export declare function fetchHttpClient(fetchImpl?: typeof fetch): HttpClient;
/** The default guard: the system resolver (A and AAAA, as answered now) and the blocked ranges. */
export declare function defaultAddressGuard(allowPrivate?: boolean): AddressGuard;
/** The `lookup` hook of a socket: the addresses it may connect to, judged AT CONNECTION TIME (DNS rebinding included). */
export declare function guardedLookup(guard: AddressGuard): LookupFunction;
/**
 * The client for URLs a USER supplied (RB3 b): the URL validated (`https`, or `http` for an administrator's target; no
 * credentials), a literal IP judged before the request, a name judged in the socket's `lookup` at connection time,
 * no redirect followed, a fresh socket per call. Never throws.
 */
export declare function guardedHttpClient(guard?: AddressGuard): HttpClient;
