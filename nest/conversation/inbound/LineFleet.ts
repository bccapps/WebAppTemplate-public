/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import type { OnModuleDestroy } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { InstanceRoleService } from '../../common/services/InstanceRoleService';
import { ingestPolled, type Connector, type IngestedUpdate, type ParseContext } from '../core/connectors/core/cjs';
import type { ConversationRuntimeOptions } from '../conversationOptions';
import { ConversationKeyService } from '../host/ConversationKeyService';
import { PollLoop, STOP_WAIT_MS, type PollSlot } from '../poll/PollLoop';
import type { ConversationLog } from '../ports';
import { ConnectorStateStore } from '../telegram/ConnectorStateStore';
import { connectorTracerOf } from '../telegram/connectorTracer';
import { traceChannel, type InboundChannel } from './inboundConstants';
import { InboundInstances } from './InboundInstances';
import { InboundUpdateRouter, type InboundVerdict } from './InboundUpdateRouter';

/** The health a polling connector tells of itself (`pollHealth()`). */
export interface LineHealth {
  readonly failures: number;
  readonly lastCode: string | null;
  readonly nextDelayMs: number;
}

/** A polling connector that holds its OWN line (Signal's daemon, Discord's Gateway). */
export interface LineConnector {
  pollHealth(): LineHealth;
}

/** A polling connector with the way to close its line, or the code of why it could not be built. */
export type LineBuilt<C> = { ok: true; connector: C; close: () => void } | { ok: false; code: string };

export type IgnoredUpdate = Extract<IngestedUpdate, { type: 'ignored' }>;

/** What one poll cycle of one instance did. `delayMs` is how long the loop waits before the next one. */
export type LineTickOutcome =
  | { status: 'unknown' | 'busy' | 'elsewhere' | 'stopped'; delayMs: number }
  | { status: 'failed'; code: string; delayMs: number }
  | { status: 'lost'; delayMs: number; handled: number; dropped: number }
  | { status: 'polled'; delayMs: number; updates: number; handled: number; unhandled: number; failed: number; ignored: number };

/** One polled instance in this process. */
export interface LineSlot<C> extends PollSlot {
  /** The registered (sending) connector this slot was made for: the slot is current only while the instance list still holds THIS object. */
  readonly sender: Connector;
  /** The polling connector, built when this process takes the lease (its own line); null while another process owns the instance. */
  poll: C | null;
  /** Ends the polling connector's line. */
  closePoll: (() => void) | null;
  /** Host ms until which this process knows it holds the lease (set at each take and renewal): a polling connector kept past it may hold what another owner read. */
  heldUntil: number;
}

/** What the admin screen reads about an instance of this process. */
export interface LineFleetStatus {
  instance: string;
  /** True when this process holds the instance's poll lease now. */
  owned: boolean;
  running: boolean;
  failures: number;
  lastCode: string | null;
}

/** What a channel fixes of its fleet. */
export interface LineFleetSettings {
  readonly channel: InboundChannel;
  /** The trace of the poll (`conversation.<channel>.poll`). */
  readonly check: string;
  readonly leaseMs: number;
  readonly idleMs: number;
  /** The fixed words a failure is reported with (anything else: `OTHER`). */
  readonly codes: readonly string[];
  /** Codes an operator must act on: traced as a violation. */
  readonly violations: ReadonlySet<string>;
  /** Ignored codes that fire all the time: counted, never traced one by one. */
  readonly quiet: ReadonlySet<string>;
  /** True when a poll in flight WAITS on the line: the line is closed before the loop waits for its cycles, so stopping or replacing an instance takes no time. */
  readonly closeFirst: boolean;
}

/** The services every fleet needs (the subclass gets them injected). */
export interface LineFleetDeps {
  readonly instances: InboundInstances;
  readonly states: ConnectorStateStore;
  readonly router: InboundUpdateRouter;
  readonly keys: ConversationKeyService;
  readonly runtime: Pick<ConversationRuntimeOptions, 'background'>;
  readonly log: ConversationLog;
  readonly role: InstanceRoleService;
}

/**
 * The poll loop of a channel whose polling connector holds a LINE of its own (Signal: C9.6; Discord's Gateway: 2026-12-26), on the shared loop (`PollLoop`) and the shared
 * state (`ConnectorStateStore`, `conv_connector_state`). What every such channel has in common:
 *  - ONE worker reads an instance at a time across processes (the lease: a conditional UPDATE, the loser reads nothing); the lease is taken again at each cycle, renewed after a
 *    poll that read something and BEFORE each update handed to the handlers, and every health write is the owner's (`report` is conditional on the lease owner);
 *  - the polling connector is built when the lease is TAKEN, with its own line, the configuration judged again and the secrets read by reference again; it is closed when the
 *    lease is lost, the instance goes or the loop stops;
 *  - the registered connector (what a delivery speaks through) never polls; updates are handed to the router with it as their connector;
 *  - a lease lost during a batch stops it there (`LEASE_LOST`, a violation, with the count of what was not handled);
 *  - the wait between cycles is the connector's own `pollHealth().nextDelayMs` (short when well, 5 s doubled up to 15 min on failure).
 * Loops run only on a worker process with `background` on; every process registers the senders. Never a person, a text or a secret in a trace: codes and the instance only.
 */
export abstract class LineFleet<C extends LineConnector> implements OnModuleDestroy {
  /** The clock (host ms); a spec replaces it. */
  clock: () => number = Date.now;
  private readonly slots = new Map<string, LineSlot<C>>();
  /** Instances whose loop stopped because their configuration FAILS or a key is off (still listed): their state row stays, until the list stops naming them. */
  private readonly retained = new Set<string>();
  private readonly loop: PollLoop<LineSlot<C>, LineTickOutcome>;
  private unsubscribe: (() => void) | null = null;
  private reconciling: Promise<void> = Promise.resolve();

  protected constructor(
    protected readonly settings: LineFleetSettings,
    protected readonly deps: LineFleetDeps,
  ) {
    const { channel, idleMs } = settings;
    this.loop = new PollLoop(this.slots, deps.states, {
      channel,
      idleMs,
      cycle: (slot) => this.cycle(slot),
      crashed: (slot) => {
        this.closePoll(slot);
        this.trace('info', { instance: slot.instance, code: 'CYCLE_FAILED' });
        return { status: 'failed', code: 'CYCLE_FAILED', delayMs: idleMs };
      },
    });
  }

  /** Builds the polling connector of a running instance, its secrets read by reference again. */
  protected abstract build(instance: string): Promise<LineBuilt<C>>;

  /** Before each poll of a held line. */
  protected async beforePoll(_instance: string): Promise<void> {}

  /** After each good poll, before its updates are handed over. */
  protected afterPoll(_instance: string, _poll: C): void {}

  /** An ignored update, before it is counted. True: not to be traced on its own (the channel knows what it is). */
  protected async isQuiet(_slot: LineSlot<C>, _poll: C, _update: IgnoredUpdate): Promise<boolean> {
    return false;
  }

  /** The host is done with the first `count` updates of the batch in hand (0: none, or an empty batch). False when the lease is no longer ours. */
  protected async handledUpTo(_slot: LineSlot<C>, _poll: C, _count: number): Promise<boolean> {
    return true;
  }

  /** How long to wait after a failed poll (the connector's own backoff unless the channel knows better). */
  protected delayAfter(_slot: LineSlot<C>, _code: string, health: LineHealth): number {
    return health.nextDelayMs;
  }

  /** The word a failure leaves in the shared health (the code itself, unless the channel has one that must stand until a good poll). */
  protected async standingCode(_slot: LineSlot<C>, code: string): Promise<string> {
    return code;
  }

  /** After a failed poll was reported, before the wait of `delayMs`. */
  protected async afterFailure(_slot: LineSlot<C>, _poll: C, _delayMs: number): Promise<void> {}

  /** At start-up, once the first reading of the list is done: follows the instance list from now on, and starts the loops on a polling worker. */
  async begin(): Promise<void> {
    this.loop.polling = this.deps.runtime.background && this.deps.role.isWorker();
    this.unsubscribe ??= this.deps.instances.subscribe(() => void this.reconcile());
    await this.reconcile();
  }

  async onModuleDestroy(): Promise<void> {
    this.unsubscribe?.();
    this.unsubscribe = null;
    await this.stop();
  }

  /** Stops every loop, frees every lease (another worker takes the instances at once) and closes the lines. Instances stay known. */
  async stop(): Promise<void> {
    const stopping = this.loop.stop();
    if (this.settings.closeFirst) this.closeAll();
    await stopping;
    this.closeAll();
  }

  /** Starts the loops of every known instance (what `begin` does on a worker; a spec calls it to run the real loop). */
  start(): void {
    this.loop.start();
  }

  /** Makes the instances of this process exactly the running ones of the channel: removes the gone or replaced, adds the new. One pass at a time. */
  reconcile(): Promise<void> {
    this.reconciling = this.reconciling.then(() => this.apply()).catch(() => undefined);
    return this.reconciling;
  }

  /** The instances of this process and their health (this process's view; the shared one is `ConnectorStateStore.stateOf`). */
  status(): LineFleetStatus[] {
    return [...this.slots.values()].map((slot) => {
      const health = slot.poll?.pollHealth() ?? null;
      return { instance: slot.instance, owned: slot.owned, running: !slot.stopped && this.loop.polling, failures: health?.failures ?? 0, lastCode: health?.lastCode ?? null };
    });
  }

  /** One poll cycle of one instance (the loop calls it; a spec drives it directly). Never throws. */
  async tick(instance: string): Promise<LineTickOutcome> {
    return this.loop.tick(instance);
  }

  /** The lease owner of a known instance (for a spec), or undefined. */
  leaseOwnerOf(instance: string): string | undefined {
    return this.slots.get(instance)?.owner;
  }

  protected trace(outcome: 'ok' | 'info' | 'violation', fields: Record<string, string | number>): void {
    this.deps.log.trace(this.settings.check, outcome, fields);
  }

  protected codeOf(raw: string): string {
    return this.settings.codes.includes(raw) ? raw : 'OTHER';
  }

  protected closePoll(slot: LineSlot<C>): void {
    const close = slot.closePoll;
    [slot.poll, slot.closePoll] = [null, null];
    try {
      close?.();
    } catch {
      // A line that cannot be closed is already gone: nothing to do, nothing to say.
    }
  }

  private closeAll(): void {
    for (const slot of this.slots.values()) this.closePoll(slot);
  }

  private async apply(): Promise<void> {
    const { channel } = this.settings;
    for (const slot of [...this.slots.values()]) {
      if (!this.isCurrent(slot)) await this.drop(slot);
    }
    for (const running of this.deps.instances.list(channel)) {
      if (!this.slots.has(running.instance)) this.add(running.instance, running.connector);
    }
    for (const instance of [...this.retained]) {
      if (this.slots.has(instance) || !this.isListed(instance)) await this.release(instance);
    }
  }

  /** An instance that is no longer retained: its state row forgotten unless it is back in the fleet or still listed. */
  private async release(instance: string): Promise<void> {
    this.retained.delete(instance);
    if (!this.slots.has(instance) && !this.isListed(instance)) await this.deps.states.forget(this.settings.channel, instance).catch(() => undefined);
  }

  private add(instance: string, sender: Connector): void {
    const slot: LineSlot<C> = { instance, sender, owner: randomUUID(), poll: null, closePoll: null, heldUntil: 0, busy: false, owned: false, stopped: false, releaseOnIdle: false, inflight: null, timer: null };
    this.slots.set(instance, slot);
    if (this.loop.polling) this.loop.schedule(slot, 0);
  }

  /**
   * The instance is gone (removed from the list, or its connector replaced): its loop stops, its lease is freed, its line closed, its state row forgotten when the list no longer
   * names it. `fromCycle`: called by its own cycle, which cannot be waited for.
   */
  private async drop(slot: LineSlot<C>, fromCycle = false): Promise<void> {
    if (this.slots.get(slot.instance) === slot) this.slots.delete(slot.instance);
    await this.loop.retire(slot);
    this.closePoll(slot);
    if (this.settings.closeFirst && !fromCycle) await this.loop.settle(slot, STOP_WAIT_MS);
    if (this.isListed(slot.instance)) this.retained.add(slot.instance);
    else await this.release(slot.instance);
  }

  private isListed(instance: string): boolean {
    return this.deps.instances.status().some((status) => status.channel === this.settings.channel && status.instance === instance);
  }

  /** True while the instance list still holds the very connector this slot was made for. */
  private isCurrent(slot: LineSlot<C>): boolean {
    return this.deps.instances.get(this.settings.channel, slot.instance)?.connector === slot.sender;
  }

  private parseContext(): ParseContext {
    return { t: this.clock(), refOf: this.deps.keys.refHasher().forChannel(this.settings.channel) };
  }

  /** One cycle; whatever it ends on, a slot told to stop meanwhile (retired, loop stopped) leaves no line open: a line built or kept by a cycle that was in flight is closed here. */
  private async cycle(slot: LineSlot<C>): Promise<LineTickOutcome> {
    try {
      return await this.runCycle(slot);
    } finally {
      if (slot.stopped) this.closePoll(slot);
    }
  }

  private async runCycle(slot: LineSlot<C>): Promise<LineTickOutcome> {
    const { channel, idleMs, leaseMs } = this.settings;
    if (!this.isCurrent(slot)) {
      await this.drop(slot, true);
      return this.stopped();
    }
    // A lease that ran out while this process was failing (or stalled) may have been held by another process in between: the line kept here then holds copies of
    // what that owner read and handled. `tryLease` would hand the lease back without a word when the other released it, so the expiry is judged here: built afresh.
    if (slot.poll !== null && this.clock() >= slot.heldUntil) this.closePoll(slot);
    const owned = await this.deps.states.tryLease(channel, slot.instance, slot.owner, this.clock(), leaseMs);
    slot.owned = owned;
    if (owned) slot.heldUntil = this.clock() + leaseMs;
    if (!owned) {
      // Another process reads: what this one had built holds a line that never read what the owner read — closed, built afresh when the lease is taken.
      this.closePoll(slot);
      return { status: 'elsewhere', delayMs: idleMs };
    }
    if (slot.poll === null) {
      const refused = await this.startPoller(slot);
      if (refused !== null) return refused;
    }
    await this.beforePoll(slot.instance);
    // `stop()` or a removed account may have closed the line during that wait.
    return slot.poll === null ? this.stopped() : this.poll(slot, slot.poll);
  }

  private stopped(): LineTickOutcome {
    return { status: 'stopped', delayMs: this.settings.idleMs };
  }

  /** Builds the polling connector (its own line; the configuration judged again): null when the poll may go on, else the failed outcome (reported, traced by code). */
  private async startPoller(slot: LineSlot<C>): Promise<LineTickOutcome | null> {
    const built = await this.build(slot.instance);
    if (built.ok === false) return this.failedStart(slot, built.code);
    if (slot.stopped) {
      // Retired while the secrets were read: the line just opened is never used.
      built.close();
      return this.stopped();
    }
    [slot.poll, slot.closePoll] = [built.connector, built.close];
    return null;
  }

  private async failedStart(slot: LineSlot<C>, raw: string): Promise<LineTickOutcome> {
    const code = this.codeOf(raw);
    await this.deps.states.report(this.settings.channel, slot.instance, slot.owner, { failures: 1, lastCode: await this.standingCode(slot, code) }, this.clock());
    this.trace('info', { instance: slot.instance, code, failures: 1 });
    return { status: 'failed', code, delayMs: this.settings.idleMs };
  }

  private async poll(slot: LineSlot<C>, poll: C): Promise<LineTickOutcome> {
    const result = await ingestPolled(poll as unknown as Connector, { context: this.parseContext(), tracer: connectorTracerOf(this.deps.log) });
    const health = poll.pollHealth();
    // A line closed under a waiting poll (the instance stops) is no failure.
    if (result.ok === false) return slot.stopped ? this.stopped() : this.failed(slot, poll, result.detail ?? result.code, health);
    this.afterPoll(slot.instance, poll);
    // Whatever was read is in hand now: the lease must still be ours to hand any of it on. A quiet line writes nothing here: many of them are most of the day's writes.
    if ((result.updates.length > 0 && !(await this.renewed(slot))) || !(await this.handledUpTo(slot, poll, 0))) return this.lost(slot, 0, result.updates.length);
    return this.process(slot, poll, result.updates, health);
  }

  /** Extends the lease (the owner's conditional UPDATE) and remembers until when: false when it is not ours any more. */
  protected async renewed(slot: LineSlot<C>, ttlMs: number = this.settings.leaseMs): Promise<boolean> {
    const now = this.clock();
    const ok = await this.deps.states.renew(this.settings.channel, slot.instance, slot.owner, now, ttlMs);
    if (ok) slot.heldUntil = now + ttlMs;
    return ok;
  }

  private async failed(slot: LineSlot<C>, poll: C, raw: string, health: LineHealth): Promise<LineTickOutcome> {
    const code = this.codeOf(raw);
    await this.deps.states.report(this.settings.channel, slot.instance, slot.owner, { failures: health.failures, lastCode: await this.standingCode(slot, code) }, this.clock());
    this.trace(this.settings.violations.has(code) ? 'violation' : 'info', { instance: slot.instance, code, failures: health.failures });
    const delayMs = this.delayAfter(slot, code, health);
    await this.afterFailure(slot, poll, delayMs);
    return { status: 'failed', code, delayMs };
  }

  /** The lease is gone: what is left of the batch in hand is not handled (counted), the polling connector closed (a later takeover builds afresh). */
  private lost(slot: LineSlot<C>, handled: number, dropped: number): LineTickOutcome {
    slot.owned = false;
    this.closePoll(slot);
    if (slot.stopped) return this.stopped();
    this.trace('violation', { instance: slot.instance, code: 'LEASE_LOST', handled, dropped });
    return { status: 'lost', delayMs: this.settings.idleMs, handled, dropped };
  }

  private async process(slot: LineSlot<C>, poll: C, updates: readonly IngestedUpdate[], health: LineHealth): Promise<LineTickOutcome> {
    const context = this.deps.router.contextFor(this.settings.channel, slot.sender, 'poll', this.clock());
    const tally = { handled: 0, unhandled: 0, failed: 0, ignored: 0 };
    for (const [at, update] of updates.entries()) {
      if (slot.stopped || !this.isCurrent(slot) || !(await this.renewed(slot))) return this.lost(slot, tally.handled, updates.length - at);
      if (update.type === 'ignored') await this.ignore(slot, poll, update, tally);
      else tally[await this.dispatch(update, context)] += 1;
      if (!(await this.handledUpTo(slot, poll, at + 1))) return this.lost(slot, tally.handled, updates.length - at - 1);
    }
    // A working poll that carries a standing issue (failures 0, the code in `lastCode`) reports it: the settings page shows it until it is over.
    await this.deps.states.report(this.settings.channel, slot.instance, slot.owner, { failures: 0, lastCode: health.lastCode === null ? null : this.codeOf(health.lastCode) }, this.clock());
    if (updates.length > 0) this.trace('ok', { instance: slot.instance, updates: updates.length, ...tally });
    return { status: 'polled', delayMs: health.nextDelayMs, updates: updates.length, ...tally };
  }

  /** What the channel sends all the time (`quiet`, `isQuiet`) is counted, never traced one by one; any other ignored code is traced. */
  private async ignore(slot: LineSlot<C>, poll: C, update: IgnoredUpdate, tally: { ignored: number }): Promise<void> {
    const { code } = update;
    tally.ignored += 1;
    if (!this.settings.quiet.has(code) && !(await this.isQuiet(slot, poll, update))) traceChannel(this.deps.log, this.settings.channel, 'inbound', 'info', { code: `IGNORED_${code}`.slice(0, 64), instance: slot.instance });
  }

  private async dispatch(update: IngestedUpdate, context: ReturnType<InboundUpdateRouter['contextFor']>): Promise<InboundVerdict> {
    return this.deps.router.dispatch(update, context);
  }
}
