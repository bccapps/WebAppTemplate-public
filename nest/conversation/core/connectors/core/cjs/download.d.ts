import type { HttpClient } from './http.js';
import type { DeliveryResult } from './types.js';
/** The whole of a `fetchAttachment`, ms, when the caller gives none; the ceiling is `MAX_DOWNLOAD_DEADLINE_MS`. */
export declare const DEFAULT_DOWNLOAD_DEADLINE_MS = 45000;
export declare const MAX_DOWNLOAD_DEADLINE_MS = 120000;
export type AttachmentFetch = {
    readonly ok: true;
    readonly bytes: Uint8Array;
    readonly size: number;
} | {
    readonly ok: false;
    readonly result: DeliveryResult;
};
export interface FetchAttachmentOptions {
    /** Largest file accepted, bytes: clamped to the connector's own ceiling. Judged on the size the channel declares, on the read and on the bytes received. */
    readonly maxBytes?: number;
    /** Hard deadline of the whole fetch, ms (default 45 s, at most 120 s), enforced even when the HTTP client ignores its own timeout. */
    readonly deadlineMs?: number;
}
/** What one fetch may use. `signal` is aborted at the deadline. */
export interface DownloadSpan {
    readonly maxBytes: number;
    readonly signal: AbortSignal;
    /** Ms left before the deadline, 1 at least: the timeout of the next call. */
    remainingMs(): number;
}
/** Where a file is: its address, already judged by the connector (https, one of the channel's own hosts), and what its channel wants to serve it. */
export interface DownloadSource {
    readonly url: string;
    readonly headers?: Readonly<Record<string, string>>;
    readonly sourceId: string;
}
/** A fetch refused for good, under a fixed code. */
export declare function refusedFetch(code: string): AttachmentFetch;
/** `work` against the deadline and the size asked for: late is `TIMEOUT`, a throw is `failureCode`, both transient. Never throws. */
export declare function boundedFetch(options: FetchAttachmentOptions, ceilingBytes: number, failureCode: string, work: (span: DownloadSpan) => Promise<AttachmentFetch>): Promise<AttachmentFetch>;
/** The bytes at an address the connector judged. The media type the server answers is not read: what the bytes are is for the host to find out. */
export declare function downloadFile(http: HttpClient, source: DownloadSource, span: DownloadSpan, nowMs: number): Promise<AttachmentFetch>;
/** The address of a file when it is https, on one of `hosts`, without a port nor credentials; else null. */
export declare function fileAddressOn(hosts: ReadonlySet<string>, raw: unknown): string | null;
