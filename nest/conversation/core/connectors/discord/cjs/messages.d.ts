/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ParseContext, ParsedUpdate } from '../../core/cjs/index.js';
import type { GatewayEvent } from './gateway.js';
import type { UpdateSite } from './updates.js';
/** The kind that marks a batch the connector's own `poll()` built. */
export declare const GATEWAY_BATCH = "discord.gateway/1";
/** What one `poll()` hands to `parseUpdate`. */
export interface GatewayBatch {
    readonly kind: typeof GATEWAY_BATCH;
    readonly events: readonly GatewayEvent[];
    /** Events lost since the last poll (the line's buffer was full, a frame could not be read). */
    readonly dropped: number;
}
/** What the reading of a message needs beside `UpdateSite`. */
export interface MessageSite extends UpdateSite {
    /** Messages of the servers are read (the host opened salons). */
    readonly servers: boolean;
    /** The user ids that are the bot itself. */
    readonly self: readonly string[];
}
/** True for a batch of the connector's own poll (its `via` is judged by the caller: a webhook body of this shape is never one). */
export declare function isGatewayBatch(body: unknown): body is GatewayBatch;
/** Every event of a batch, in order. */
export declare function parseGatewayBatch(batch: GatewayBatch, site: MessageSite, context: ParseContext): ParsedUpdate[];
