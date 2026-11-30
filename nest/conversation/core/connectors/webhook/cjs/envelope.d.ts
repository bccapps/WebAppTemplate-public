/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ExecuteRequest } from '../../core/cjs/index.js';
export declare const ENVELOPE_SCHEMA = "vcc.webhook.delivery/1";
/** One file the plan carries, by metadata only (the bytes and the host's ref never leave). */
export interface EnvelopeAttachment {
    readonly name: string;
    readonly mime: string;
    readonly size: number;
}
/** Where the question can be answered (`answerOn` block): a webhook has no inbound, the answer goes through these channels. */
export type EnvelopeAnswerOn = readonly string[];
/** How a ticket closed (`outcome` block): the facts a receiver can act on; never the answerer nor the free text. */
export interface EnvelopeOutcome {
    readonly closure: string;
    readonly actionId?: string;
    readonly via?: string;
}
export interface WebhookEnvelope {
    readonly schema: typeof ENVELOPE_SCHEMA;
    /** The delivery key of the core (`t:<ticketId>`): also the `Idempotency-Key` header; stable across retries. */
    readonly deliveryKey: string;
    /** The conversation the host names (`ExecuteRequest.conversationId`); absent when it names none. */
    readonly conversation?: string;
    /** ISO 8601 UTC time of THIS attempt (a retry sends a new one). */
    readonly sentAt: string;
    readonly markup: string;
    readonly chunks: readonly string[];
    readonly attachments: readonly EnvelopeAttachment[];
    readonly answerOn?: EnvelopeAnswerOn;
    readonly outcome?: EnvelopeOutcome;
}
/** The envelope of one delivery. Buttons, fallback replies and attachment refs are not part of it. */
export declare function buildEnvelope(request: ExecuteRequest, sentAtMs: number): WebhookEnvelope;
