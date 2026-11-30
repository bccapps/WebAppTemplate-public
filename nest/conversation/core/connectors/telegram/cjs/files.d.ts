/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ChannelTarget, DeliveryResult, ExecuteOutcome, Redactor, RenderAttachment } from '../../core/cjs/index.js';
import type { BotApi } from './botApi.js';
import type { UploadFile, UploadOptions } from './uploads.js';
/** Bot API: a bot downloads files of 20 MB at most (`getFile`). The ceiling of `fetchAttachment`'s `maxBytes`. */
export declare const MAX_DOWNLOAD_BYTES: number;
/** The whole of a `fetchAttachment` (`getFile` + download), ms, when the caller gives none; the ceiling is `MAX_DEADLINE_MS`. */
export declare const DEFAULT_DOWNLOAD_DEADLINE_MS = 45000;
export declare const MAX_DEADLINE_MS = 120000;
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
export interface FileOptions {
    readonly files?: FilePort;
    /** Largest file sent, bytes (default and ceiling `MAX_UPLOAD_BYTES`). */
    readonly maxUploadBytes?: number;
    readonly redact: Redactor;
}
/** Who a token is (public facts only). */
export type BotIdentity = {
    readonly ok: true;
    readonly id: string;
    readonly username: string | null;
} | {
    readonly ok: false;
    readonly result: DeliveryResult;
};
export type AttachmentFetch = {
    readonly ok: true;
    readonly bytes: Uint8Array;
    readonly size: number;
} | {
    readonly ok: false;
    readonly result: DeliveryResult;
};
export interface FetchAttachmentOptions {
    /** Largest file accepted, bytes: clamped to 1-`MAX_DOWNLOAD_BYTES` (not a positive integer: the ceiling). Judged on `getFile`'s size, on the read and on the bytes received. */
    readonly maxBytes?: number;
    /** Hard deadline of the whole fetch, ms, enforced here even when the HTTP client ignores its own timeout (default 45 s, at most 120 s). */
    readonly deadlineMs?: number;
}
export declare class TelegramFiles {
    #private;
    constructor(api: BotApi, options: FileOptions);
    /** `getMe`: the bot behind the token. Refused when Telegram's id is not the token's own, or the account is not a bot. */
    getMe(): Promise<BotIdentity>;
    /** The bytes of the file `ref` (a `file_id` of an update, `InboundEvent.input.ref`), at most `maxBytes`, within the deadline. Never throws. */
    fetchAttachment(ref: string, options?: FetchAttachmentOptions): Promise<AttachmentFetch>;
    /** One file to one chat. Refused before any call (`FILE_TOO_LARGE`, `FILE_EMPTY`, `BAD_ADDRESS`, a wrong photo or voice type…). `sent` = the message id. */
    sendFile(target: ChannelTarget, file: UploadFile, options?: UploadOptions): Promise<ExecuteOutcome>;
    /** True when a `FilePort` was given: the files of a plan are then sent (else the plan's text goes alone, `ATTACHMENTS_SKIPPED`). */
    get sendsAttachments(): boolean;
    /** The plan's attachments checked before anything is sent: their number and declared sizes. A refusal code, or null. */
    attachmentProblem(attachments: readonly RenderAttachment[]): string | null;
    /**
     * Reads the plan's attachments through the port, ALL of them and BEFORE anything is sent: a port failure then fails the whole
     * plan with nothing sent, so a retry never sends the text twice. Each read is given `min(declared size, cap)`; a file that is
     * not bytes, is empty, is larger than the cap or larger than the plan declared (`FILE_SIZE_MISMATCH`: the port is the host's,
     * its answer is checked, not trusted) is refused here. Returns the files in order, or the failure.
     */
    readAttachments(attachments: readonly RenderAttachment[]): Promise<UploadFile[] | DeliveryResult>;
    /** Sends files already read (`readAttachments`), in order, to `target` (each a photo or a document); the refs sent so far come back with a failure. */
    sendFiles(target: ChannelTarget, files: readonly UploadFile[]): Promise<ExecuteOutcome>;
}
