/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ParseContext, ParsedUpdate } from '../../core/cjs/index.js';
/** Who the connector speaks for: what an update is stamped with. */
export interface EventSite {
    readonly channel: string;
    readonly profile: string;
    readonly instance: string;
    /** The bot's own user id: its events are never read. */
    readonly self: string;
    /** Lower-case server names the person of a direct room may be on (`allowedServers`); absent = any. */
    readonly allowedServers?: ReadonlySet<string>;
}
/** One batch entry: the room must be direct, the sender its other member, the room unencrypted, the event an `m.text` message. */
export declare function parseOneEvent(entry: unknown, site: EventSite, context: ParseContext): ParsedUpdate;
/**
 * A verified body: the batch `poll()` built. Any other shape is one `ignored` (never a throw). `verifyWebhook` refuses every
 * call (polling only), so a webhook-branded body never reaches here in production.
 */
export declare function parseMatrixBody(body: unknown, site: EventSite, context: ParseContext): ParsedUpdate[];
