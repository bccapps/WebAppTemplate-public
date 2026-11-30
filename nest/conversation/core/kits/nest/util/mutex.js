"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.KeyedMutex = void 0;
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/** Serialises async work per key inside the process (the in-process half of S1; the lease is the cross-process half). */
class KeyedMutex {
    #tails = new Map();
    /** Runs `work` after every earlier call with the same key has settled; a failure does not block the next call. */
    run(key, work) {
        const previous = this.#tails.get(key) ?? Promise.resolve();
        const result = previous.then(work, work);
        const tail = result.then(() => undefined, () => undefined);
        this.#tails.set(key, tail);
        void tail.then(() => {
            if (this.#tails.get(key) === tail)
                this.#tails.delete(key);
        });
        return result;
    }
    /** Keys with work queued or running (for tests). */
    get size() {
        return this.#tails.size;
    }
}
exports.KeyedMutex = KeyedMutex;
