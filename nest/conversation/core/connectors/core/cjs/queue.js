"use strict";
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// The send queue of a channel account (plan §6; vx-public `TelegramSender`), the ONE implementation every connector uses (it
// was copied five times before the lot N0c): sends, edits and deletes run one after the other, in the order they were asked, so
// two deliveries never interleave their chunks. At most `max` wait: the excess is refused (the connector answers
// `failed/transient/QUEUE_FULL` and the core relaunches it later) rather than queued for ever. The spacing between calls is the
// injected `HttpClient`'s (`sourceId`) or the connector's own, not a sleep here.
Object.defineProperty(exports, "__esModule", { value: true });
exports.KeyedSerialQueue = exports.SerialQueue = exports.QUEUE_FULL = void 0;
/** What `run` answers when the queue is full (the work was NOT started). */
exports.QUEUE_FULL = Symbol('queue-full');
/** Runs async work serially; a failing job never blocks the next one. */
class SerialQueue {
    #max;
    #tail = Promise.resolve();
    #size = 0;
    constructor(max) {
        this.#max = max;
    }
    /** The number of jobs waiting or running. */
    get size() {
        return this.#size;
    }
    run(work) {
        if (this.#size >= this.#max)
            return Promise.resolve(exports.QUEUE_FULL);
        this.#size += 1;
        // The job gives its place back BEFORE its promise settles: whoever awaits it sees the queue as it is, never one job too many.
        const job = async () => {
            try {
                return await work();
            }
            finally {
                this.#size -= 1;
            }
        };
        const result = this.#tail.then(job, job);
        this.#tail = result.then(() => undefined, () => undefined);
        return result;
    }
}
Object.defineProperty(exports, "SerialQueue", { enumerable: true, get: function () { return SerialQueue; } });
/**
 * One `SerialQueue` per key (Matrix: one per room, so two deliveries to the same room never interleave while two rooms still
 * send in parallel). A key's queue exists only while it has work: an idle key costs nothing, so a long-lived connector does not
 * grow with the rooms it has ever written to.
 */
class KeyedSerialQueue {
    #max;
    #entries = new Map();
    constructor(maxPerKey) {
        this.#max = maxPerKey;
    }
    /** The number of keys with work waiting or running. */
    get activeKeys() {
        return this.#entries.size;
    }
    async run(key, work) {
        const entry = this.#entries.get(key) ?? { queue: new SerialQueue(this.#max), pending: 0 };
        this.#entries.set(key, entry);
        entry.pending += 1;
        try {
            return await entry.queue.run(work);
        }
        finally {
            entry.pending -= 1;
            if (entry.pending === 0 && this.#entries.get(key) === entry)
                this.#entries.delete(key);
        }
    }
}
Object.defineProperty(exports, "KeyedSerialQueue", { enumerable: true, get: function () { return KeyedSerialQueue; } });
