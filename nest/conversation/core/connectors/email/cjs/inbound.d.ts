/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ParseContext, ParsedUpdate } from '../../core/cjs/index.js';
import type { InboundMail } from './types.js';
export interface InboundSettings {
    readonly channel: string;
    readonly profile: string;
    readonly instance: string;
    readonly messageIdDomain: string;
    readonly maxFiles: number;
    readonly maxFileBytes: number;
    readonly requireSenderAuth: boolean;
}
/** The raw id behind a keyed message ref (`refOf(mailRawId(messageId))`): the lower-case bare Message-ID, which the host also hashes from each `sent` ref. */
export declare function mailRawId(messageId: string): string;
/** One inbound mail as parsed updates (pure: same mail, same updates). */
export declare function parseMail(mail: InboundMail, settings: InboundSettings, context: ParseContext): ParsedUpdate[];
