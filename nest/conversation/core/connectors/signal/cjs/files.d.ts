/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { AttachmentFetch, FetchAttachmentOptions } from '../../core/cjs/index.js';
import type { SignalTransport } from './transport.js';
/** The ceiling of `fetchAttachment`'s `maxBytes` (a voice message of 5 minutes is about 3 MiB). */
export declare const MAX_DOWNLOAD_BYTES: number;
/** The longest answer line `getAttachment` is allowed for a file of `maxBytes`: its base64 and the envelope. */
export declare const replyBytesOf: (maxBytes: number) => number;
export declare const isAttachmentId: (value: unknown) => value is string;
/** `att:<declared size, 0 when unknown>:<attachment id>`. */
export declare const attachmentRefOf: (size: number, id: string) => string;
export declare function parseAttachmentRef(ref: unknown): {
    readonly size: number;
    readonly id: string;
} | null;
export interface FileOptions {
    readonly transport: SignalTransport;
    readonly account: string;
    readonly accountParam: boolean;
    /** `getAttachment` wants a recipient or a group and reads neither: the bot itself is named, so no person is. */
    readonly selfUuid: string;
}
export declare class SignalFiles {
    #private;
    constructor(options: FileOptions);
    /** The bytes of a file a person sent (`InboundEvent.input.ref`), at most `maxBytes`, within the deadline. */
    fetch(ref: string, options?: FetchAttachmentOptions): Promise<AttachmentFetch>;
}
