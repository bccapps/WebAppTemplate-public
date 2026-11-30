/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ParseContext, ParsedUpdate } from '../../core/cjs/index.js';
/** Text kept from one message (Slack allows 40 000; the core's inbound text is bounded to 4000 code points like Telegram's). */
export declare const INBOUND_MAX_CHARS = 4000;
/** Who and where a connector speaks for: what an update is stamped with. `instance` is the workspace id. */
export interface UpdateSite {
    readonly channel: string;
    readonly profile: string;
    readonly instance: string;
    /** When set, a payload of another app (`api_app_id`) is ignored. */
    readonly appId?: string;
}
/** The text of a message: decoded, bounded (`…` last); empty when nothing is left. */
export declare function boundText(text: string): string;
/**
 * A verified body: an Events API object (`url_verification`, `event_callback`), an interactivity payload (`block_actions`) or the
 * fields of a slash command (`slash_command`, built by `ingestSlackWebhook`). Any other shape is one `ignored` (never a throw).
 */
export declare function parseSlackBody(body: unknown, site: UpdateSite, context: ParseContext): ParsedUpdate[];
