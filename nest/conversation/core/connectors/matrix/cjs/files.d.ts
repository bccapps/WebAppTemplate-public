/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { AttachmentFetch, FetchAttachmentOptions } from '../../core/cjs/index.js';
import type { MatrixApi } from './api.js';
/** The ceiling of `fetchAttachment`'s `maxBytes`. */
export declare const MAX_DOWNLOAD_BYTES: number;
export interface Media {
    readonly serverName: string;
    readonly mediaId: string;
}
/** The two parts of an `mxc://` URI, or null. */
export declare function mediaOf(url: unknown): Media | null;
/** `mxc:<declared size, 0 when unknown>:<server>/<media id>`. */
export declare const attachmentRefOf: (size: number, { serverName, mediaId }: Media) => string;
export declare function parseAttachmentRef(ref: unknown): (Media & {
    readonly size: number;
}) | null;
/** The bytes of a file a person sent (`InboundEvent.input.ref`), at most `maxBytes`, within the deadline. */
export declare function fetchMedia(api: MatrixApi, ref: string, nowMs: number, options?: FetchAttachmentOptions): Promise<AttachmentFetch>;
