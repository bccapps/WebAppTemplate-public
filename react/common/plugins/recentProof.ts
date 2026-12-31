/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

/** Runs a call and, when the server asks for a recent proof of identity, obtains one and runs it again with it. */
export type RecentProofReplay = <T>(call: (proof?: string) => Promise<T>) => Promise<T>;

let replay: RecentProofReplay | null = null;

/** Extension point of {@link withRecentProof}, filled by the module that owns the accounts (`user`). Pass `null` to unregister (tests). */
export function registerRecentProof(next: RecentProofReplay | null): void {
  replay = next;
}

/** Wraps a call the server may refuse without a recent proof. Nothing registered (no `user` module): the call runs as is. */
export function withRecentProof<T>(call: (proof?: string) => Promise<T>): Promise<T> {
  return replay ? replay(call) : call();
}

/** Whether a rejection means that the person gave up the confirmation: nothing failed, nothing to report. */
export function isProofCancelled(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 'STEP_UP_CANCELLED';
}
