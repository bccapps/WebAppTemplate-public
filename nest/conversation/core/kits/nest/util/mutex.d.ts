/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/** Serialises async work per key inside the process (the in-process half of S1; the lease is the cross-process half). */
export declare class KeyedMutex {
    #private;
    /** Runs `work` after every earlier call with the same key has settled; a failure does not block the next call. */
    run<T>(key: string, work: () => Promise<T>): Promise<T>;
    /** Keys with work queued or running (for tests). */
    get size(): number;
}
