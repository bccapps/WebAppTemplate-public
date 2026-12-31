/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { AttachmentFetch, DeliveryResult, FetchAttachmentOptions, FilePort, HttpClient, Redactor, RenderAttachment, UploadFile } from '../../core/cjs/index.js';
import type { MultipartBody } from '../../core/cjs/index.js';
import type { DiscordApi } from './discordApi.js';
/** Discord's default limit of a file a bot sends: 10 MiB (docs.discord.com reference, « Uploading Files »); the files of one message stay under it together. */
export declare const MAX_UPLOAD_BYTES: number;
/** Files of one message, and of one plan. */
export declare const MAX_FILES = 10;
/** The ceiling of `fetchAttachment`'s `maxBytes`. */
export declare const MAX_DOWNLOAD_BYTES: number;
/** The hosts Discord serves attachments from: the only ones a file is fetched at. */
export declare const FILE_HOSTS: ReadonlySet<string>;
export type { AttachmentFetch, FetchAttachmentOptions };
export interface FileOptions {
    readonly api: DiscordApi;
    readonly http: HttpClient;
    readonly sourceId: string;
    readonly redact: Redactor;
    readonly clock: () => number;
    readonly files?: FilePort;
}
export declare class DiscordFiles {
    #private;
    constructor(options: FileOptions);
    /** True when a `FilePort` was given: the files of a plan are then sent (else its text goes alone, `ATTACHMENTS_SKIPPED`). */
    get sends(): boolean;
    /** What is wrong with a plan's files before anything is read or sent (their number, their declared sizes), or null. */
    problem(attachments: readonly RenderAttachment[]): string | null;
    /** The multipart messages of a plan's files, all read BEFORE anything is sent; the failure of the first that cannot be. */
    prepare(attachments: readonly RenderAttachment[], flags?: number): Promise<MultipartBody[] | DeliveryResult>;
    /** Files already in hand as multipart messages: as many in one as `MAX_UPLOAD_BYTES` and `MAX_FILES` take. A file that is empty, not bytes or too large refuses them all. `flags`: of the messages. */
    bodies(files: readonly UploadFile[], flags?: number): MultipartBody[] | DeliveryResult;
    /** The bytes of a file a person sent (`InboundEvent.input.ref`), at most `maxBytes`, within the deadline. Never throws. */
    fetch(ref: string, options?: FetchAttachmentOptions): Promise<AttachmentFetch>;
}
