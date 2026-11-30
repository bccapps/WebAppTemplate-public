/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/** What `run` answers when the queue is full (the work was NOT started). */
export declare const QUEUE_FULL: unique symbol;
/** Runs async work serially; a failing job never blocks the next one. */
export declare class SerialQueue {
    #private;
    constructor(max: number);
    /** The number of jobs waiting or running. */
    get size(): number;
    run<T>(work: () => Promise<T>): Promise<T | typeof QUEUE_FULL>;
}
/**
 * One `SerialQueue` per key (Matrix: one per room, so two deliveries to the same room never interleave while two rooms still
 * send in parallel). A key's queue exists only while it has work: an idle key costs nothing, so a long-lived connector does not
 * grow with the rooms it has ever written to.
 */
export declare class KeyedSerialQueue {
    #private;
    constructor(maxPerKey: number);
    /** The number of keys with work waiting or running. */
    get activeKeys(): number;
    run<T>(key: string, work: () => Promise<T>): Promise<T | typeof QUEUE_FULL>;
}
