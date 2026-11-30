/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { Connector, PressOrigin } from './connector.js';
import type { Redactor } from './redaction.js';
import type { DeliveryResult } from './types.js';
/** The wait for an acknowledgement, ms: under the 3 s of Slack and Discord with room for the host's own latency. */
export declare const DEFAULT_ACK_TIMEOUT_MS = 2000;
/** The longest wait an acknowledgement may be given, ms (Slack and Discord answer within 3 s: beyond, the press has failed anyway). */
export declare const MAX_ACK_TIMEOUT_MS = 10000;
export interface AcknowledgeOptions {
    /** A short notice shown to the person (the channel bounds it again). */
    readonly text?: string;
    /** Deadline, ms, clamped to 1-`MAX_ACK_TIMEOUT_MS` (default `DEFAULT_ACK_TIMEOUT_MS`; not a finite number: the default). */
    readonly timeoutMs?: number;
    /** Masks the notice (default `maskKnownSecrets`). */
    readonly redactor?: Redactor;
}
/**
 * `connector.acknowledge(origin, text)` under a deadline. A connector without `acknowledge` gives `skipped/NOT_SUPPORTED`;
 * one that throws or rejects (or a redactor that throws) `failed/transient/ACK_FAILED`; one that does not answer in time `failed/transient/ACK_TIMEOUT`;
 * anything it answers is made contract-safe (`sanitizeResult`). The notice is masked here before the connector sees it.
 */
export declare function acknowledgePress(connector: Connector, origin: PressOrigin, options?: AcknowledgeOptions): Promise<DeliveryResult>;
