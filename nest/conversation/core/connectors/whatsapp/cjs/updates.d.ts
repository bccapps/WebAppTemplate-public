/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ParseContext, ParsedUpdate } from '../../core/cjs/index.js';
/** Text kept from one message (WhatsApp allows 4096; the core's inbound text is bounded to 4000 code points like Telegram's). */
export declare const INBOUND_MAX_CHARS = 4000;
/** Updates read from one POST (Meta batches up to 1000). */
export declare const MAX_UPDATES = 1000;
/** A message dated later than this after the receive time is refused (clock skew allowance). */
export declare const FUTURE_SKEW_MS = 300000;
/** Who and where a connector speaks for. `instance` is the business number's id. */
export interface UpdateSite {
    readonly channel: string;
    readonly profile: string;
    readonly instance: string;
    /** Messages older than this (their own signed `timestamp`) are refused. */
    readonly maxAgeMs: number;
}
/** The text of a message: controls dropped, trimmed, bounded (`…` last); empty when nothing is left. */
export declare function boundText(text: string): string;
/** The fixed ignored code of one `statuses[]` entry: its kind, a failed one by the class of its error code (`statusFailureCode`). */
export declare function statusCode(status: unknown): string;
/**
 * A verified body: a `whatsapp_business_account` notification. Any other shape is one `ignored` (never a throw); at most
 * `MAX_UPDATES` updates are read (one `ignored('TOO_MANY_UPDATES')` closes a longer list).
 */
export declare function parseWhatsAppBody(body: unknown, site: UpdateSite, context: ParseContext): ParsedUpdate[];
