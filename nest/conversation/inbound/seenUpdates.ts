/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

/** Longest a seen update reference is remembered (Meta redelivers within hours; two days is a wide margin): 48 hours. */
export const SEEN_UPDATES_TTL_MS = 48 * 3_600_000;
/** Most references remembered per business number (the oldest are dropped first). */
export const SEEN_UPDATES_MAX = 10_000;

/**
 * The update references this process has already handed to the handlers, per instance: a bounded in-memory set (at most `max` per instance, none older than
 * `ttlMs`, the oldest dropped first) for the webhook channels whose connector leaves the dedupe to the host (WhatsApp, lot C9.5: Meta redelivers a
 * notification until it gets a 2xx, and the handlers have effects of their own — a link attempt, a how-to notice). A reference is the connector's
 * namespaced `updateRef`, never a content or a number. Per process: another process (or a restart) may run a redelivery once more, which the handlers'
 * own idempotence (a line is written once per update reference) absorbs. Pure but for its own state.
 */
export class SeenUpdates {
  private readonly byInstance = new Map<string, Map<string, number>>();

  constructor(
    private readonly ttlMs: number = SEEN_UPDATES_TTL_MS,
    private readonly max: number = SEEN_UPDATES_MAX,
  ) {}

  /** True when `ref` was already marked on `instance` and not yet expired; otherwise marks it (at `now`) and returns false. */
  markOrSeen(instance: string, ref: string, now: number): boolean {
    const refs = this.byInstance.get(instance) ?? new Map<string, number>();
    this.byInstance.set(instance, refs);
    const at = refs.get(ref);
    if (at !== undefined && now - at < this.ttlMs) return true;
    refs.delete(ref);
    refs.set(ref, now);
    this.trim(refs, now);
    return false;
  }

  /** Forgets `ref` (an update whose handling failed is run again when the sender redelivers it). */
  forget(instance: string, ref: string): void {
    this.byInstance.get(instance)?.delete(ref);
  }

  private trim(refs: Map<string, number>, now: number): void {
    for (const [ref, at] of refs) {
      if (refs.size <= this.max && now - at < this.ttlMs) return;
      refs.delete(ref);
    }
  }
}
