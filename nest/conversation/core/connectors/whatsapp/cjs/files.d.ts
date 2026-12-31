/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { AttachmentFetch, FetchAttachmentOptions } from '../../core/cjs/index.js';
import type { WhatsAppApi } from './api.js';
/** The largest audio WhatsApp accepts (16 MB), the ceiling of `fetchAttachment`'s `maxBytes`. */
export declare const MAX_DOWNLOAD_BYTES: number;
/** The host Meta's media addresses are on: the only one a file is fetched at. */
export declare const FILE_HOSTS: ReadonlySet<string>;
/** The bytes of the media `ref` names, at most `maxBytes`, within the deadline. Never throws. */
export declare function fetchMedia(api: WhatsAppApi, ref: string, options?: FetchAttachmentOptions): Promise<AttachmentFetch>;
