/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { InboundEnvelope, InboundMeta, ParseContext, ParsedUpdate } from '../../core/cjs/index.js';
/** Text kept from one command (Discord allows 6000 across options; the core's inbound text is bounded to 4000 code points like Telegram's and Slack's). */
export declare const INBOUND_MAX_CHARS = 4000;
/** At most this many arguments of a command are read. */
export declare const MAX_ARGS = 100;
/** Discord's PONG: `{"type":1}` with a JSON content type (docs.discord.com interactions/overview, read 2026-11-29). */
export declare const PONG_BODY = "{\"type\":1}";
/** Who and where a connector speaks for: what an update is stamped with. `instance` is the application id. */
export interface UpdateSite {
    readonly channel: string;
    readonly profile: string;
    readonly instance: string;
}
export type Raw = Record<string, unknown>;
export declare function isRecord(value: unknown): value is Raw;
export declare const ignored: (code: string, updateRef?: string) => ParsedUpdate;
export declare function envelopeOf(site: UpdateSite, context: ParseContext, updateRef: string, user: string): InboundEnvelope;
/** The sender's display label (`global_name`, else `username`): personal data, cleaned and masked by `ingest*`, never traced. */
export declare function labelOf(user: Raw): Pick<InboundMeta, 'senderLabel'>;
/**
 * A verified body: `PING` (the handshake), a slash command or a pressed button. Any other shape is one `ignored` (never a throw).
 */
export declare function parseDiscordBody(body: unknown, site: UpdateSite, context: ParseContext): ParsedUpdate[];
