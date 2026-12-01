/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

const WINDOW_MS = 60_000;

/**
 * How many unsigned `GET` handshakes one instance answers a minute, whoever calls (lot C9.5). A handshake carries no signature: its only secret is the verify
 * token, so the per-address limit of the route is not enough — many addresses together must not be able to guess it. The count is per INSTANCE (only a
 * RUNNING instance ever takes a slot: the map holds at most one entry per configured instance), a fixed one-minute window, kept in this process's memory (like
 * the module's other soft caps: with N processes the budget is N times larger, still far from a guessable rate). Beyond it the call is refused before the token
 * is compared. Pure but for its own state; the clock is the caller's.
 */
export class HandshakeBudget {
  private readonly slots = new Map<string, { startedAt: number; count: number }>();

  constructor(private readonly perMinute: number) {}

  /** Takes one slot of `key`'s current minute; false when the minute's budget is spent. */
  allow(key: string, now: number): boolean {
    const slot = this.slots.get(key);
    if (slot === undefined || now - slot.startedAt >= WINDOW_MS || now < slot.startedAt) {
      this.slots.set(key, { startedAt: now, count: 1 });
      return true;
    }
    if (slot.count >= this.perMinute) return false;
    slot.count += 1;
    return true;
  }
}
