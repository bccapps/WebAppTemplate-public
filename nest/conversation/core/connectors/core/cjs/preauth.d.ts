/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { Connector } from './connector.js';
import type { IngestOptions, IngestResult } from './ingest.js';
declare const MINT: unique symbol;
/** What the host declares when it creates the door. */
export interface PreAuthenticatedDoorOptions {
    /** The source prefixes this door vouches for (`['a2a.', 'fed-gw.']`): each 1-32 characters of a source's alphabet and ending in `.` or `:` (`a2a` alone would vouch for `a2a-evil`). At least one. */
    readonly sourcePrefixes: readonly string[];
}
/** What a pre-authenticated call adds to the usual `IngestOptions`. */
export interface PreAuthenticatedOptions extends IngestOptions {
    /** Who the host authenticated, an id such as `a2a.<key id>` (1-64 characters, `[A-Za-z0-9_.:-]`), starting with one of the door's prefixes. */
    readonly source: string;
}
/**
 * The host's capability to hand bodies it authenticated itself to a connector that accepts them. Create it with
 * `createPreAuthenticatedDoor`, once, at startup. HOST ONLY: see this file's header.
 */
export declare class PreAuthenticatedDoor {
    #private;
    constructor(mint: typeof MINT, prefixes: readonly string[]);
    /**
     * A body the host already authenticated (`body` is the decoded value, not bytes), parsed like a webhook's: refused
     * `NOT_SUPPORTED` when the connector does not accept pre-authenticated bodies, `BAD_SOURCE` when `source` is malformed or not
     * one the door vouches for; otherwise the same checks and the same untrusted, unidentified output as `ingestWebhook`.
     * The connector's `parseUpdate` sees `via: 'host'` and `source`.
     */
    ingest(connector: Connector, body: unknown, options: PreAuthenticatedOptions): IngestResult;
}
/** Creates the door; throws (setup error) unless `sourcePrefixes` is a non-empty list of well-formed prefixes, each ending in `.` or `:`. */
export declare function createPreAuthenticatedDoor(options: PreAuthenticatedDoorOptions): PreAuthenticatedDoor;
export {};
