/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { EmailAttachmentRef, EmailNoticeLang } from './types.js';
export interface SplitAttachments {
    /** Attached, in plan order: their total is within the cap. */
    readonly kept: readonly EmailAttachmentRef[];
    /** Named in the body instead, in plan order. */
    readonly degraded: readonly EmailAttachmentRef[];
}
/**
 * The files within `maxBytes` in total, and the rest. The LARGEST file is degraded first (the later one on a tie) until
 * the total fits, which keeps the most files attached.
 */
export declare function splitByCap(files: readonly EmailAttachmentRef[], maxBytes: number): SplitAttachments;
/** One plain line per file left out of the mail (`Pièce jointe : clip.mp4 (76 Mo)`), for the caller to escape. */
export declare function noticeLines(files: readonly EmailAttachmentRef[], lang: EmailNoticeLang, redact: (text: string) => string): string[];
