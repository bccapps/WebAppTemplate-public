/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// This browser's Web Push subscription follows the signed-in person (lot CX0, the rule of `interaction`'s host): once the person who subscribed it leaves
// (logout, session end, another account), it is dropped, so a shared device never keeps showing the previous person's notices. Pure.

/** The id of the signed-in person, `null` when nobody is signed in. */
export type SessionUserId = number | string | null;

/** `unsubscribe` when the person changes away from a known one (to nobody or to someone else); `keep` otherwise (a reload keeps it). */
export function webPushActionOnSessionChange(previous: SessionUserId, current: SessionUserId): 'keep' | 'unsubscribe' {
  return previous !== null && String(previous) !== String(current ?? '') ? 'unsubscribe' : 'keep';
}

/** Remembers the signed-in person and calls `unsubscribe` (never awaited, never throwing) each time it changes away from a known one. */
export function createWebPushSessionTracker(unsubscribe: () => Promise<void>, initial: SessionUserId = null): { observe(current: SessionUserId): 'keep' | 'unsubscribe' } {
  let previous = initial;
  return {
    observe(current) {
      const action = webPushActionOnSessionChange(previous, current);
      previous = current;
      if (action === 'unsubscribe') void unsubscribe().catch(() => undefined);
      return action;
    },
  };
}
