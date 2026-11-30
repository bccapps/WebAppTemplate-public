/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ExecuteRequest } from '../../core/cjs/index.js';
export declare const MESSAGE_SCHEMA = "vcc.agent.message/1";
/** Characters of text accepted by default (a longer message is refused, never cut). */
export declare const DEFAULT_MAX_TEXT_CHARS = 4000;
export declare const MAX_TEXT_CHARS_LIMIT = 16000;
/** Largest request body accepted or sent by default, bytes. */
export declare const DEFAULT_MAX_REQUEST_BYTES: number;
export interface EnvelopeAttachment {
    readonly name: string;
    readonly mime: string;
    readonly size: number;
}
/** The wire message. `peer` is the SENDER's id; `agent` the agent of that peer that speaks. */
export interface AgentMessage {
    readonly schema: typeof MESSAGE_SCHEMA;
    readonly peer: string;
    readonly messageId: string;
    readonly agent: {
        readonly id: string;
        readonly label?: string;
    };
    /** Inbound only: accepted, not used. Never sent: the host's conversation id stays with the host. */
    readonly conversation?: string;
    /** The id of the message of the receiver this one answers (the wire id of one of its deliveries, as it sent it). */
    readonly inReplyTo?: string;
    readonly text: string;
    /** Outbound metadata only (name, type, size; never bytes nor a host ref). Inbound: accepted, dropped. */
    readonly attachments?: readonly EnvelopeAttachment[];
}
/** What the connector keeps of an inbound message. */
export interface ReadMessage {
    readonly peer: string;
    readonly messageId: string;
    readonly agentId: string;
    readonly agentLabel?: string;
    readonly inReplyTo?: string;
    readonly text: string;
}
export type ReadResult = {
    readonly ok: true;
    readonly message: ReadMessage;
} | {
    readonly ok: false;
    readonly code: string;
};
/** The text a peer wrote, made one plain reading: `\r` gone, controls and bidi overrides gone, outer blanks trimmed. */
export declare function cleanText(raw: string): string;
/** `ok: false` carries a fixed code (`UNKNOWN_FIELD`, `SCHEMA_UNSUPPORTED`, `ENVELOPE_INVALID`, `TEXT_EMPTY`, `TEXT_TOO_LARGE`). */
export declare function readAgentMessage(body: unknown, maxTextChars: number): ReadResult;
export interface SpeakingAs {
    readonly id: string;
    readonly label?: string;
}
/**
 * The message of one delivery: the plan's text chunks, the peer's message this answers (`ChannelTarget.thread`), attachment
 * metadata, under `messageId` (the keyed wire id, never the delivery key). Buttons, fallback replies, blocks, signed payloads,
 * attachment refs, the conversation id and the target address are not part of it, by construction (they are not read).
 */
export declare function buildAgentMessage(request: ExecuteRequest, instance: string, agent: SpeakingAs, messageId: string): AgentMessage;
