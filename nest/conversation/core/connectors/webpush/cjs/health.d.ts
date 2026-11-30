/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { DeliveryResult } from '../../core/cjs/index.js';
export type PushAdvice = 'none' | 'disable' | 'delete' | 'check-key';
export interface PushHealthOptions {
    /** Consecutive `VAPID_REJECTED` of ONE subscription after which it is advised `disable` (default 5). */
    readonly disableAfter?: number;
    /** Distinct subscriptions refused at the same time (inside the window) after which the fault is advised to be the KEY (`check-key`, nothing is disabled; default 3). */
    readonly keySuspectAfter?: number;
    /** A refusal older than this (ms since the subscription's last refusal) no longer counts (default 24 h). */
    readonly windowMs?: number;
    /** Subscriptions followed at once, the oldest dropped first (default 10 000). */
    readonly maxTracked?: number;
}
export declare class PushHealth {
    #private;
    constructor(options?: PushHealthOptions);
    /**
     * Feeds one outcome of subscription `subscriptionId` and returns what to do about THAT subscription:
     * `delete` (`SUBSCRIPTION_GONE`: remove it), `disable` (`disableAfter` consecutive `VAPID_REJECTED`, while the fault does not look like
     * the key), `check-key` (several subscriptions are refused at once: check the VAPID pair and `sub`, touch no subscription), `none`.
     * A `sent` clears the subscription's count; any other answer (429, 5xx, no answer) neither counts nor clears.
     */
    record(subscriptionId: string, result: DeliveryResult, nowMs: number): PushAdvice;
    /** Forget a subscription (the host disabled or deleted it). */
    forget(subscriptionId: string): void;
}
