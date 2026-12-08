/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable, Optional, type OnModuleDestroy } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { InstanceRoleService } from '../../common/services/InstanceRoleService';
import { ingestPolled, type Connector, type IngestedUpdate, type ParseContext } from '../core/connectors/core/cjs';
import type { PollHealth, SignalConnector } from '../core/connectors/signal/cjs';
import { ConversationKeyService } from '../host/ConversationKeyService';
import { PollLoop, type PollSlot } from '../poll/PollLoop';
import { CONVERSATION_LOG, type ConversationLog } from '../ports';
import { ConnectorStateStore } from '../telegram/ConnectorStateStore';
import { connectorTracerOf } from '../telegram/connectorTracer';
import type { ConversationRuntimeOptions } from '../conversationOptions';
import { CONVERSATION_OPTIONS } from '../ports';
import { traceChannel } from './inboundConstants';
import { InboundInstances } from './InboundInstances';
import { CONVERSATION_INBOUND_OPTIONS, type InboundRuntimeOptions } from './inboundOptions';
import { InboundUpdateRouter, type InboundVerdict } from './InboundUpdateRouter';
import { SignalChallenges } from './SignalChallenges';

const SIGNAL = 'signal';

/**
 * The codes of the notifications the connector ignores that fire all the time (a delivery receipt per message, a typing indicator, the account's own sync of what
 * its other devices did, a call): counted in the cycle's tally, never traced one by one (every other ignored code is traced `IGNORED_<code>`).
 */
export const SIGNAL_QUIET_CODES: ReadonlySet<string> = new Set(['RECEIPT_IGNORED', 'TYPING_IGNORED', 'SYNC_MESSAGE', 'OWN_ACCOUNT', 'CALL_IGNORED', 'STORY_IGNORED']);

/** The failure words the fleet reports; any other word is `OTHER` (what a settings page shows next to the account: fixed words, never a value). */
export const SIGNAL_POLL_CODES = [
  'LEASE_LOST',
  'DAEMON_UNREACHABLE',
  'ENDPOINT_UNSAFE',
  'POLL_FAILED',
  'POLL_BUSY',
  'NOT_SUPPORTED',
  'CYCLE_FAILED',
  'NOT_RUNNING',
  'BAD_CONFIG',
  'SETUP_FAILED',
  'NOT_FOUND',
  'SECRET_UNREADABLE',
  'EXPERIMENTAL_NOT_ALLOWED',
  'RISK_NOT_ACKNOWLEDGED',
  'NO_ENDPOINT',
  'BAD_ENDPOINT',
  'BAD_RECEIVE_MODE',
  'BAD_ACCOUNT_MODE',
  'ACCOUNT_MISMATCH',
  'OTHER',
] as const;

export const signalPollCodeOf = (raw: string): string => ((SIGNAL_POLL_CODES as readonly string[]).includes(raw) ? raw : 'OTHER');

/** What one poll cycle of one Signal account did. `delayMs` is how long the loop waits before the next one. */
export type SignalTickOutcome =
  | { status: 'unknown' | 'busy' | 'elsewhere' | 'stopped'; delayMs: number }
  | { status: 'failed'; code: string; delayMs: number }
  | { status: 'lost'; delayMs: number; handled: number; dropped: number }
  | { status: 'polled'; delayMs: number; updates: number; handled: number; unhandled: number; failed: number; ignored: number };

/** One Signal account in this process. */
interface SignalSlot extends PollSlot {
  /** The registered (sending) connector this slot was made for: the slot is current only while the instance list still holds THIS object. */
  readonly sender: Connector;
  /** The polling connector, built when this process takes the lease (its own line to the daemon); null while another process owns the account. */
  poll: SignalConnector | null;
  /** Ends the polling connector's line to the daemon. */
  closePoll: (() => void) | null;
  /** Host ms until which this process knows it holds the lease (set at each take and renewal): a polling connector kept past it may hold what another owner read. */
  heldUntil: number;
  /** How many foreign-account notifications the polling connector had counted when last looked at (a fresh connector counts from 0): a rise is traced. */
  mismatches: number;
}

/** What the admin screen reads about an account of this process. */
export interface SignalFleetStatus {
  instance: string;
  /** True when this process holds the account's poll lease now. */
  owned: boolean;
  running: boolean;
  failures: number;
  lastCode: string | null;
}

/**
 * Lot C9.6 (EXPERIMENTAL) — the poll loop of the Signal account the app lists (`InboundInstances`), Matrix's pattern (`MatrixFleet`) on the shared loop (`PollLoop`)
 * and the shared state (`ConnectorStateStore`, `conv_connector_state`). `signal-cli` PUSHES what it receives and the connector's `poll()` hands over what its line to the
 * daemon buffered, so there is NO resume token: what differs from Matrix is that a batch read is gone from the connection.
 *  - ONE worker reads an account at a time across processes (the lease: a conditional UPDATE, the loser reads nothing); the lease is renewed after each poll and BEFORE each
 *    update handed to the handlers, and every health write is the owner's (`report` is conditional on the lease owner);
 *  - the polling connector is built when the lease is TAKEN, with its OWN connection to the daemon (a standby process never reads what a previous owner's connection
 *    already delivered), the host's configuration and both keys judged again, the secrets read by reference again; it is closed when the lease is lost, the instance goes
 *    or the loop stops;
 *  - the registered connector (what a delivery speaks through) never polls; updates are handed to the router with it as their connector;
 *  - a lease lost during a batch drops the rest of it (`LEASE_LOST`, a violation, with the count): a message the daemon pushed to this connection exists nowhere else, so
 *    the loss is the price of never writing as a process that no longer owns the account — traced, never silent;
 *  - the wait between cycles is the connector's own `pollHealth().nextDelayMs` (250 ms when well, 5 s doubled up to 15 min on failure);
 *  - `single` account mode: a notification of ANOTHER account is dropped by the connector (the rest of its batch is handled), traced as a violation `ACCOUNT_MISMATCH`, shown as the
 *    health's `lastCode` (failures 0) and its guard stops the account's sends (both lines of an instance share it).
 * Loops run only on a worker process with `background` on; every process registers the senders. Never a number, an ACI, a text or a name in a trace: codes and the
 * instance label only.
 */
@Injectable()
export class SignalFleet implements OnModuleDestroy {
  /** The clock (host ms); a spec replaces it. */
  clock: () => number = Date.now;
  private readonly slots = new Map<string, SignalSlot>();
  /** Accounts whose loop stopped because their configuration FAILS or a key is off (still listed): their health row stays, until the list stops naming them. */
  private readonly retained = new Set<string>();
  private readonly loop: PollLoop<SignalSlot, SignalTickOutcome>;
  private unsubscribe: (() => void) | null = null;
  private reconciling: Promise<void> = Promise.resolve();

  constructor(
    private readonly instances: InboundInstances,
    private readonly states: ConnectorStateStore,
    private readonly router: InboundUpdateRouter,
    private readonly keys: ConversationKeyService,
    @Inject(CONVERSATION_INBOUND_OPTIONS) private readonly options: InboundRuntimeOptions,
    @Inject(CONVERSATION_OPTIONS) private readonly runtime: Pick<ConversationRuntimeOptions, 'background'>,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
    private readonly role: InstanceRoleService,
    /** The persistent captcha-challenge flag: re-read once per poll cycle while this process has a blocked connector. Absent = the guard stays in the connector objects. */
    @Optional() private readonly challenges?: SignalChallenges,
  ) {
    this.loop = new PollLoop(this.slots, states, {
      channel: SIGNAL,
      idleMs: options.signalIdleMs,
      cycle: (slot) => this.cycle(slot),
      crashed: (slot) => {
        this.closePoll(slot);
        this.log.trace('conversation.signal.poll', 'info', { instance: slot.instance, code: 'CYCLE_FAILED' });
        return { status: 'failed', code: 'CYCLE_FAILED', delayMs: options.signalIdleMs };
      },
    });
  }

  /** At start-up, once the first reading of the list is done: follows the instance list from now on, and starts the loops on a polling worker. */
  async begin(): Promise<void> {
    this.loop.polling = this.runtime.background && this.role.isWorker();
    this.unsubscribe ??= this.instances.subscribe(() => void this.reconcile());
    await this.reconcile();
  }

  async onModuleDestroy(): Promise<void> {
    this.unsubscribe?.();
    this.unsubscribe = null;
    await this.stop();
  }

  /** Stops every loop, frees every lease (another worker takes the accounts at once) and closes the lines to the daemon. Accounts stay known. */
  async stop(): Promise<void> {
    await this.loop.stop();
    for (const slot of this.slots.values()) this.closePoll(slot);
  }

  /** Starts the loops of every known account (what `begin` does on a worker; a spec calls it to run the real loop). */
  start(): void {
    this.loop.start();
  }

  /** Makes the accounts of this process exactly the running Signal instances: removes the gone or replaced, adds the new. One pass at a time. */
  reconcile(): Promise<void> {
    this.reconciling = this.reconciling.then(() => this.apply()).catch(() => undefined);
    return this.reconciling;
  }

  /** The accounts of this process and their health (this process's view; the shared one is `ConnectorStateStore.stateOf`). */
  status(): SignalFleetStatus[] {
    return [...this.slots.values()].map((slot) => {
      const health: PollHealth | null = slot.poll?.pollHealth() ?? null;
      return { instance: slot.instance, owned: slot.owned, running: !slot.stopped && this.loop.polling, failures: health?.failures ?? 0, lastCode: health?.lastCode ?? null };
    });
  }

  /** One poll cycle of one account (the loop calls it; a spec drives it directly). Never throws. */
  async tick(instance: string): Promise<SignalTickOutcome> {
    return this.loop.tick(instance);
  }

  /** The lease owner of a known account (for a spec), or undefined. */
  leaseOwnerOf(instance: string): string | undefined {
    return this.slots.get(instance)?.owner;
  }

  private async apply(): Promise<void> {
    for (const slot of [...this.slots.values()]) {
      if (!this.isCurrent(slot)) await this.drop(slot);
    }
    for (const running of this.instances.list(SIGNAL)) {
      if (!this.slots.has(running.instance)) this.add(running.instance, running.connector);
    }
    for (const instance of [...this.retained]) {
      if (this.slots.has(instance) || !this.isListed(instance)) await this.release(instance);
    }
  }

  /** An account that is no longer retained: its health row forgotten unless it is back in the fleet or still listed. */
  private async release(instance: string): Promise<void> {
    this.retained.delete(instance);
    if (!this.slots.has(instance) && !this.isListed(instance)) await this.states.forget(SIGNAL, instance).catch(() => undefined);
  }

  private add(instance: string, sender: Connector): void {
    const slot: SignalSlot = { instance, sender, owner: randomUUID(), poll: null, closePoll: null, heldUntil: 0, mismatches: 0, busy: false, owned: false, stopped: false, releaseOnIdle: false, inflight: null, timer: null };
    this.slots.set(instance, slot);
    if (this.loop.polling) this.loop.schedule(slot, 0);
  }

  /** The account is gone (removed from the list, or its connector replaced): its loop stops, its lease is freed, its line to the daemon closed, its health row forgotten when the list no longer names it. */
  private async drop(slot: SignalSlot): Promise<void> {
    if (this.slots.get(slot.instance) === slot) this.slots.delete(slot.instance);
    await this.loop.retire(slot);
    this.closePoll(slot);
    if (this.isListed(slot.instance)) this.retained.add(slot.instance);
    else await this.release(slot.instance);
  }

  private isListed(instance: string): boolean {
    return this.instances.status().some((status) => status.channel === SIGNAL && status.instance === instance);
  }

  /** True while the instance list still holds the very connector this slot was made for. */
  private isCurrent(slot: SignalSlot): boolean {
    return this.instances.get(SIGNAL, slot.instance)?.connector === slot.sender;
  }

  private closePoll(slot: SignalSlot): void {
    const close = slot.closePoll;
    [slot.poll, slot.closePoll] = [null, null];
    try {
      close?.();
    } catch {
      // A line that cannot be closed is already gone: nothing to do, nothing to say.
    }
  }

  private parseContext(): ParseContext {
    return { t: this.clock(), refOf: this.keys.refHasher().forChannel(SIGNAL) };
  }

  /** One cycle; whatever it ends on, a slot told to stop meanwhile (retired, loop stopped) leaves no polling line open: a line built or kept by a cycle that was in flight is closed here. */
  private async cycle(slot: SignalSlot): Promise<SignalTickOutcome> {
    try {
      return await this.runCycle(slot);
    } finally {
      if (slot.stopped) this.closePoll(slot);
    }
  }

  private async runCycle(slot: SignalSlot): Promise<SignalTickOutcome> {
    if (!this.isCurrent(slot)) return this.gone(slot);
    // A lease that ran out while this process was failing (or stalled) may have been held by another process in between: the connection kept here then holds copies of
    // what that owner read and handled. `tryLease` would hand the lease back without a word when the other released it, so the expiry is judged here: built afresh.
    if (slot.poll !== null && this.clock() >= slot.heldUntil) this.closePoll(slot);
    const owned = await this.states.tryLease(SIGNAL, slot.instance, slot.owner, this.clock(), this.options.signalLeaseMs);
    slot.owned = owned;
    if (owned) slot.heldUntil = this.clock() + this.options.signalLeaseMs;
    if (!owned) {
      // Another process reads: what this one had built holds a connection that never read what the owner read — closed, built afresh when the lease is taken.
      this.closePoll(slot);
      return { status: 'elsewhere', delayMs: this.options.signalIdleMs };
    }
    if (slot.poll === null) {
      const refused = await this.startPoller(slot);
      if (refused !== null) return refused;
    }
    await this.challenges?.reconcile(slot.instance);
    return this.poll(slot, slot.poll as SignalConnector);
  }

  private async gone(slot: SignalSlot): Promise<SignalTickOutcome> {
    await this.drop(slot);
    return { status: 'stopped', delayMs: this.options.signalIdleMs };
  }

  /** Builds the polling connector (its own line to the daemon; both keys judged again): null when the poll may go on, else the failed outcome (reported, traced by code). */
  private async startPoller(slot: SignalSlot): Promise<SignalTickOutcome | null> {
    const built = await this.instances.signalPollConnector(slot.instance);
    if (built.ok === false) return this.failedStart(slot, built.code);
    if (slot.stopped) {
      // Retired while the secrets were read: the line just opened is never used.
      built.close();
      return { status: 'stopped', delayMs: this.options.signalIdleMs };
    }
    [slot.poll, slot.closePoll, slot.mismatches] = [built.connector, built.close, 0];
    return null;
  }

  private async failedStart(slot: SignalSlot, raw: string): Promise<SignalTickOutcome> {
    const code = signalPollCodeOf(raw);
    await this.states.report(SIGNAL, slot.instance, slot.owner, { failures: 1, lastCode: code }, this.clock());
    this.log.trace('conversation.signal.poll', 'info', { instance: slot.instance, code, failures: 1 });
    return { status: 'failed', code, delayMs: this.options.signalIdleMs };
  }

  private async poll(slot: SignalSlot, poll: SignalConnector): Promise<SignalTickOutcome> {
    const result = await ingestPolled(poll as unknown as Connector, { context: this.parseContext(), tracer: connectorTracerOf(this.log) });
    const health = poll.pollHealth();
    if (result.ok === false) return this.failed(slot, result.detail ?? result.code, health);
    this.noteMismatches(slot, poll);
    // Whatever was read is in hand now: the lease must still be ours to hand any of it on.
    if (!(await this.renewed(slot))) return this.lost(slot, 0, result.updates.length);
    return this.process(slot, result.updates, health);
  }

  /** Extends the lease (the owner's conditional UPDATE) and remembers until when: false when it is not ours any more. */
  private async renewed(slot: SignalSlot): Promise<boolean> {
    const now = this.clock();
    const ok = await this.states.renew(SIGNAL, slot.instance, slot.owner, now, this.options.signalLeaseMs);
    if (ok) slot.heldUntil = now + this.options.signalLeaseMs;
    return ok;
  }

  private async failed(slot: SignalSlot, raw: string, health: PollHealth): Promise<SignalTickOutcome> {
    const code = signalPollCodeOf(raw);
    await this.states.report(SIGNAL, slot.instance, slot.owner, { failures: health.failures, lastCode: code }, this.clock());
    // The socket is refused as unsafe (a folder or a file other users can write to): an operator error, the same for every person, never to be left in the dark (a violation, like
    // the lost lease).
    this.log.trace('conversation.signal.poll', code === 'ENDPOINT_UNSAFE' ? 'violation' : 'info', { instance: slot.instance, code, failures: health.failures });
    return { status: 'failed', code, delayMs: health.nextDelayMs };
  }

  /**
   * The daemon speaks as ANOTHER account than the configured one (`single` mode): the connector dropped those notifications (counted), kept ours, and its guard now stops the sends
   * of the account. An operator error, never left in the dark: a violation each time the count rises, with the instance label and the fixed code only.
   */
  private noteMismatches(slot: SignalSlot, poll: SignalConnector): void {
    const { accountMismatches } = poll.diagnostics();
    if (accountMismatches <= slot.mismatches) return;
    slot.mismatches = accountMismatches;
    this.log.trace('conversation.signal.poll', 'violation', { instance: slot.instance, code: 'ACCOUNT_MISMATCH', failures: 0 });
  }

  /** The lease is gone: the batch in hand is dropped (counted), the polling connector closed (a later takeover builds afresh). */
  private lost(slot: SignalSlot, handled: number, dropped: number): SignalTickOutcome {
    slot.owned = false;
    this.closePoll(slot);
    if (slot.stopped) return { status: 'stopped', delayMs: this.options.signalIdleMs };
    this.log.trace('conversation.signal.poll', 'violation', { instance: slot.instance, code: 'LEASE_LOST', handled, dropped });
    return { status: 'lost', delayMs: this.options.signalIdleMs, handled, dropped };
  }

  private async process(slot: SignalSlot, updates: readonly IngestedUpdate[], health: PollHealth): Promise<SignalTickOutcome> {
    const context = this.router.contextFor(SIGNAL, slot.sender, 'poll', this.clock());
    const tally = { handled: 0, unhandled: 0, failed: 0, ignored: 0 };
    for (const [at, update] of updates.entries()) {
      if (slot.stopped || !this.isCurrent(slot) || !(await this.renewed(slot))) return this.lost(slot, tally.handled, updates.length - at);
      if (update.type === 'ignored') this.ignore(slot, update.code, tally);
      else tally[await this.dispatch(update, context)] += 1;
    }
    // A working poll that carries a standing issue (`ACCOUNT_MISMATCH`: failures 0, the code in `lastCode`) reports it: the settings page shows it until the daemon names the right account.
    await this.states.report(SIGNAL, slot.instance, slot.owner, { failures: 0, lastCode: health.lastCode === null ? null : signalPollCodeOf(health.lastCode) }, this.clock());
    if (updates.length > 0) this.log.trace('conversation.signal.poll', 'ok', { instance: slot.instance, updates: updates.length, ...tally });
    return { status: 'polled', delayMs: health.nextDelayMs, updates: updates.length, ...tally };
  }

  /** The notifications the account always gets (receipts, typing, its own sync) are counted, never traced one by one; any other ignored code is traced. */
  private ignore(slot: SignalSlot, code: string, tally: { ignored: number }): void {
    tally.ignored += 1;
    if (!SIGNAL_QUIET_CODES.has(code)) traceChannel(this.log, SIGNAL, 'inbound', 'info', { code: `IGNORED_${code}`.slice(0, 64), instance: slot.instance });
  }

  private async dispatch(update: IngestedUpdate, context: ReturnType<InboundUpdateRouter['contextFor']>): Promise<InboundVerdict> {
    return this.router.dispatch(update, context);
  }
}
