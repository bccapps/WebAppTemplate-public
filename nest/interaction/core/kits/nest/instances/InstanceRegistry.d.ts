/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ConversationCoreHandle } from '../core/facade';
/** A live instance and the revision of the stored snapshot it matches. */
export interface Instance {
    handle: ConversationCoreHandle;
    revision: number;
}
/**
 * The in-memory instances, least recently used evicted (the handle is closed: it frees the WASM memory). An entry is
 * TAKEN out for the duration of a cycle and given back after it, so the eviction never closes an instance in use.
 */
export declare class InstanceRegistry {
    #private;
    private readonly capacity;
    constructor(capacity: number);
    /** Removes and returns the instance, if cached. */
    take(conversationId: string): Instance | undefined;
    /** Caches the instance as the most recently used; evicts the oldest ones beyond the capacity. */
    give(conversationId: string, instance: Instance): void;
    /** Drops (and closes) one cached instance. */
    evict(conversationId: string): void;
    /** Drops every cached instance (shutdown, or a test forcing every next call to restore from the store). */
    clear(): void;
    get size(): number;
}
/** `close()` on a lost instance may throw (a poisoned WASM): the kit only wants it gone. */
export declare function closeQuietly(handle: ConversationCoreHandle): void;
