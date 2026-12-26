import type { Redactor } from './redaction.js';
import type { DeliveryResult, RenderAttachment } from './types.js';
/** A file to send: its bytes (held by the host, handed over for the call), a name and a media type. */
export interface UploadFile {
    readonly bytes: Uint8Array;
    readonly name: string;
    readonly mime: string;
}
/** The host's door to the bytes of a plan's attachments (`RenderAttachment.ref` is its opaque id, never a URL). Given `min(declared size, cap)` as `maxBytes`; an answer longer than the declared size is refused (`FILE_SIZE_MISMATCH`). */
export interface FilePort {
    /** The file, or undefined when it is gone. May throw (a transient `FILE_READ_FAILED`). */
    read(ref: string, limits: {
        readonly maxBytes: number;
    }): Promise<{
        readonly bytes: Uint8Array;
        readonly mime?: string;
        readonly name?: string;
    } | undefined>;
}
/** One multipart upload: the whole body and the boundary its `Content-Type` names. */
export interface MultipartBody {
    readonly boundary: string;
    readonly bytes: Uint8Array;
}
/** One file part of a multipart body: its form field, its bytes, and a name already cleaned (`fileNameOf`). */
export interface MultipartFile {
    readonly field: string;
    readonly file: UploadFile;
    readonly name: string;
}
/** A media type of the right shape (lower case), else `application/octet-stream`. */
export declare function mimeOf(raw: unknown): string;
/**
 * A file name that cannot break a header or a path: masked of secrets, reduced to its last path segment, anything but
 * `[A-Za-z0-9._ -]` replaced by `_`, no leading dot, 100 characters at most; `file` when nothing is left.
 */
export declare function fileNameOf(raw: unknown, redact: Redactor): string;
/** The multipart body with a boundary found in none of the parts (a random one, redrawn on the unlikely hit); null when none was found. */
export declare function multipartBody(fields: ReadonlyArray<readonly [string, string]>, files: readonly MultipartFile[]): MultipartBody | null;
/**
 * Reads a plan's attachments through the port, ALL of them and BEFORE anything is sent: a port failure then fails the whole
 * plan with nothing sent, so a retry never sends the text twice. Each read is given `min(declared size, cap)`; a file that is
 * not bytes, is empty, is larger than the cap or larger than the plan declared (`FILE_SIZE_MISMATCH`: the port is the host's,
 * its answer is checked, not trusted) is refused here. Returns the files in order, or the failure.
 */
export declare function readPlanFiles(port: FilePort, attachments: readonly RenderAttachment[], cap: number): Promise<UploadFile[] | DeliveryResult>;
