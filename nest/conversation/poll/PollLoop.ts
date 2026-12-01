/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { ConnectorStateStore } from '../telegram/ConnectorStateStore';

/** What a polled instance carries for the loop: its lease owner and the flags of its cycle. A fleet's runtime object extends it. */
export interface PollSlot {
  readonly instance: string;
  /** This runtime's own lease owner: an instance removed and added again is ANOTHER owner, so the old runtime's cycle and the new one never both hold the lease. */
  readonly owner: string;
  busy: boolean;
  owned: boolean;
  stopped: boolean;
  /** Set when the lease must be freed as soon as the cycle in flight ends (a cycle cannot be interrupted: it may be inside a long poll). */
  releaseOnIdle: boolean;
  /** The cycle in flight, for `stop()` to wait for (null between cycles). */
  inflight: Promise<unknown> | null;
  timer: NodeJS.Timeout | null;
}

/** The outcomes the loop itself produces (the fleet's own outcome type includes them). */
export interface IdleOutcome {
  status: 'unknown' | 'busy' | 'stopped';
  delayMs: number;
}

export interface PollLoopHooks<S extends PollSlot, O extends { delayMs: number }> {
  /** The channel of the connector-state rows (the lease). */
  channel: string;
  /** How long a stopped or unknown instance, and a worker that does not hold the lease, waits before asking again. */
  idleMs: number;
  /** One poll cycle of one instance (the lease and everything else is the fleet's). May throw: `crashed` words it. */
  cycle(slot: S): Promise<O>;
  /** The outcome of a cycle that threw (the fleet traces it, by code). */
  crashed(slot: S): O;
}

/** Least wait between two cycles of one instance. */
export const MIN_DELAY_MS = 1_000;
/** How long `stop()` waits for a cycle in flight before it frees the lease anyway (a long poll cannot be cut). */
export const STOP_WAIT_MS = 2_000;

/**
 * The loop every polled connector shares (Telegram's bots, Matrix's accounts: lots C4a, C9.4): one timer per instance, one cycle at a time per instance
 * (`tick`: a second call while one runs answers `busy`), the lease freed when the instance stops (at once, or as soon as the cycle in flight ends: it still
 * polls under it, freeing it earlier would let a new runtime poll too), `stop()` waiting a bounded time for the cycles in flight. What a cycle DOES (the
 * lease, the resume token, the updates) is the fleet's: it gets the slot and returns the outcome whose `delayMs` is the wait before the next one.
 * The fleet owns the `slots` map (the loop only reads it).
 */
export class PollLoop<S extends PollSlot, O extends { delayMs: number }> {
  /** True while the loops run (a worker with `background` on, or a spec that called `start`). */
  polling = false;

  constructor(
    readonly slots: ReadonlyMap<string, S>,
    private readonly states: ConnectorStateStore,
    private readonly hooks: PollLoopHooks<S, O>,
  ) {}

  /** Starts the loops of every registered instance (what a worker does at start-up; a spec calls it to run the real loop). */
  start(): void {
    this.polling = true;
    for (const slot of this.slots.values()) {
      slot.stopped = false;
      if (slot.timer === null) this.schedule(slot, 0);
    }
  }

  /** Stops every loop and frees every lease (another worker takes the instances at once). Instances stay registered. */
  async stop(): Promise<void> {
    this.polling = false;
    await Promise.all(
      [...this.slots.values()].map(async (slot) => {
        slot.stopped = true;
        if (slot.timer !== null) clearTimeout(slot.timer);
        slot.timer = null;
        await this.settle(slot, STOP_WAIT_MS);
        await this.releaseLease(slot);
      }),
    );
  }

  /** An instance leaves the fleet: its timer is cleared and its lease freed (a cycle in flight finishes under its own owner and frees it itself). */
  async retire(slot: S): Promise<void> {
    slot.stopped = true;
    if (slot.timer !== null) clearTimeout(slot.timer);
    slot.timer = null;
    await this.releaseLease(slot);
  }

  /** Frees the instance's lease now, or as soon as the cycle in flight ends. */
  async releaseLease(slot: S): Promise<void> {
    if (slot.busy) slot.releaseOnIdle = true;
    else await this.states.release(this.hooks.channel, slot.instance, slot.owner).catch(() => undefined);
  }

  /** Schedules the next cycle (nothing when the instance or the loops are stopped). */
  schedule(slot: S, delayMs: number): void {
    if (slot.stopped || !this.polling) return;
    slot.timer = setTimeout(() => void this.run(slot), delayMs);
    slot.timer.unref?.();
  }

  /** One poll cycle of one instance (the timer calls it; a spec drives it directly). Never throws. */
  async tick(instance: string): Promise<O | IdleOutcome> {
    const slot = this.slots.get(instance);
    if (slot === undefined) return { status: 'unknown', delayMs: this.hooks.idleMs };
    if (slot.busy) return { status: 'busy', delayMs: MIN_DELAY_MS };
    if (slot.stopped) return { status: 'stopped', delayMs: this.hooks.idleMs };
    slot.busy = true;
    const running = this.guarded(slot);
    slot.inflight = running;
    return running;
  }

  private async run(slot: S): Promise<void> {
    slot.timer = null;
    const outcome = await this.tick(slot.instance);
    this.schedule(slot, Math.max(MIN_DELAY_MS, outcome.delayMs));
  }

  private async guarded(slot: S): Promise<O> {
    try {
      return await this.hooks.cycle(slot);
    } catch {
      return this.hooks.crashed(slot);
    } finally {
      slot.busy = false;
      slot.inflight = null;
      if (slot.releaseOnIdle && slot.stopped) await this.states.release(this.hooks.channel, slot.instance, slot.owner).catch(() => undefined);
      slot.releaseOnIdle = false;
    }
  }

  /** Waits (at most `capMs`) for the cycle in flight of an instance that was told to stop: it sees `stopped` at its next step. */
  private async settle(slot: S, capMs: number): Promise<void> {
    if (slot.inflight === null) return;
    let timer: NodeJS.Timeout | undefined;
    const cap = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, capMs);
      timer.unref?.();
    });
    await Promise.race([slot.inflight.catch(() => undefined), cap]);
    clearTimeout(timer);
  }
}
