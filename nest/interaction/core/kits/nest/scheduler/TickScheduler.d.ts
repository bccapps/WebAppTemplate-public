/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { KitTracer } from '../actions/tracer';
import type { ConversationHost } from '../host/ConversationHost';
import type { ConversationStore } from '../store/ConversationStore';
import { type Clock } from '../util/clock';
export interface SchedulerOptions {
    clock?: Clock;
    /** How long a reserved wake stays reserved if its worker dies before saving (default 30 000). */
    claimMs?: number;
    /** Most wakes taken per poll (default 20). */
    batch?: number;
}
/**
 * S4. Each conversation's next wake is stored with its snapshot (`wake_at`). A poll reserves the due ones, by a conditional
 * `UPDATE` (portable: no `SKIP LOCKED`, no advisory lock), sends each a `tick` through the host (which saves the snapshot and
 * the next `wake_at`, or removes it) and frees the reservation. Two schedulers on one database never send the same wake
 * twice, a `tick` is never sent before `wakeAt`, and a worker that dies after reserving only delays the wake until its
 * reservation lapses.
 */
export declare class TickScheduler {
    #private;
    private readonly store;
    private readonly host;
    private readonly tracer;
    constructor(store: ConversationStore, host: ConversationHost, tracer: KitTracer, options?: SchedulerOptions);
    /** One poll: returns how many ticks were sent. */
    pollOnce(): Promise<number>;
}
