"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.InstanceRegistry = void 0;
exports.closeQuietly = closeQuietly;
/**
 * The in-memory instances, least recently used evicted (the handle is closed: it frees the WASM memory). An entry is
 * TAKEN out for the duration of a cycle and given back after it, so the eviction never closes an instance in use.
 */
class InstanceRegistry {
    capacity;
    #entries = new Map();
    constructor(capacity) {
        this.capacity = capacity;
    }
    /** Removes and returns the instance, if cached. */
    take(conversationId) {
        const instance = this.#entries.get(conversationId);
        this.#entries.delete(conversationId);
        return instance;
    }
    /** Caches the instance as the most recently used; evicts the oldest ones beyond the capacity. */
    give(conversationId, instance) {
        this.#entries.delete(conversationId);
        this.#entries.set(conversationId, instance);
        while (this.#entries.size > this.capacity) {
            const oldest = this.#entries.keys().next();
            if (oldest.done)
                return;
            this.evict(oldest.value);
        }
    }
    /** Drops (and closes) one cached instance. */
    evict(conversationId) {
        const instance = this.#entries.get(conversationId);
        this.#entries.delete(conversationId);
        if (instance !== undefined)
            closeQuietly(instance.handle);
    }
    /** Drops every cached instance (shutdown, or a test forcing every next call to restore from the store). */
    clear() {
        for (const id of [...this.#entries.keys()])
            this.evict(id);
    }
    get size() {
        return this.#entries.size;
    }
}
exports.InstanceRegistry = InstanceRegistry;
/** `close()` on a lost instance may throw (a poisoned WASM): the kit only wants it gone. */
function closeQuietly(handle) {
    try {
        handle.close();
    }
    catch {
        // Already unusable.
    }
}
