/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { InstanceRoleService } from '../../common/services/InstanceRoleService';
import { ingestPolled, type Connector, type IngestedUpdate, type ParseContext } from '../core/connectors/core/cjs';
import { isUserId, type MatrixBatch, type MatrixConnector, type PollHealth } from '../core/connectors/matrix/cjs';
import type { ConversationRuntimeOptions } from '../conversationOptions';
import { ConversationKeyService } from '../host/ConversationKeyService';
import { PollLoop, type PollSlot } from '../poll/PollLoop';
import { CONVERSATION_LOG, CONVERSATION_OPTIONS, type ConversationLog } from '../ports';
import { ConnectorStateStore, isSaneToken } from '../telegram/ConnectorStateStore';
import { connectorTracerOf } from '../telegram/connectorTracer';
import { traceChannel } from './inboundConstants';
import { InboundInstances } from './InboundInstances';
import { CONVERSATION_INBOUND_OPTIONS, type InboundRuntimeOptions } from './inboundOptions';
import { InboundUpdateRouter, type InboundVerdict } from './InboundUpdateRouter';

const MATRIX = 'matrix';
/** The poll code of a `400` to `/sync`, what a homeserver is supposed to answer when the token it is sent is unknown to it (unconfirmed against a real server: README « Matrix »). */
const BAD_REQUEST_CODE = 'HTTP_400';
/**
 * The resume token is dropped (history is not replayed) only after this many `400` in a row — ANY other outcome of a poll (a timeout, a `502`, a success…)
 * breaks the run — spread over at least `STALE_MIN_AGE_MS`: one stray `400` from a proxy or a maintenance page while the homeserver restarts must never make
 * the account skip every message sent during the outage. (The connector reports a `400` as `HTTP_400` whatever its body: a proxy's HTML page and a Matrix
 * `errcode` cannot be told apart from the host, so the count and the time floor are what protect the token.)
 */
export const STALE_AFTER_BAD_REQUESTS = 3;
/** Minimum time between the first and the last `400` of the run (see `STALE_AFTER_BAD_REQUESTS`). */
export const STALE_MIN_AGE_MS = 10 * 60_000;
/** The codes of a poll that stops sends through the account (the shared health, `sendRefusal`): the token is another account's, or refused. */
const ACCOUNT_REFUSED_CODES: ReadonlySet<string> = new Set(['ACCOUNT_MISMATCH', 'TOKEN_INVALID']);

/** The sender label the connector gives (`senderLabel`) stops at 64 characters (`LABEL_MAX` of its events, the core's `SENDER_LABEL_MAX`); a Matrix user id may be 255 bytes. */
const CONNECTOR_LABEL_MAX = 64;

/**
 * An inbound update whose sender label the connector left off because her Matrix user id is past its 64-character cap, with that id restored from the poll's raw
 * events (`senders`: keyed reference → user id, built by `MatrixFleet.noteLongSenders`). The id is a CANDIDATE only by construction: it is the very string the
 * keyed reference `sender.ref` was computed from, and `ConversationChannelDeliveries.verifiedPeerOf` re-checks it against the link's `sender_ref` before any send.
 * Any other update, an update that has a label, or a reference no event of the batch explains comes back unchanged. Pure.
 */
export function withSenderLabel(update: IngestedUpdate, senders: ReadonlyMap<string, string>): IngestedUpdate {
  if (update.type !== 'inbound' || update.senderLabel !== undefined) return update;
  const sender = senders.get(update.inbound.sender.ref);
  return sender === undefined ? update : { ...update, senderLabel: sender };
}

/** The failure words the fleet reports; any other word is `OTHER`, except `HTTP_<status>` (a fixed shape: what a settings page shows next to the account). */
export const MATRIX_POLL_CODES = [
  'LEASE_LOST',
  'TOKEN_INVALID',
  'ACCOUNT_MISMATCH',
  'RATE_LIMITED',
  'CONSENT_REQUIRED',
  'HOMESERVER_UNAVAILABLE',
  'TIMEOUT',
  'NETWORK',
  'ADDRESS_REFUSED',
  'HTTPS_REQUIRED',
  'POLL_FAILED',
  'POLL_BUSY',
  'NOT_SUPPORTED',
  'CYCLE_FAILED',
  'NOT_RUNNING',
  'BAD_CONFIG',
  'SETUP_FAILED',
  'NOT_FOUND',
  'SINCE_RESET',
  'OTHER',
] as const;

export const pollCodeOf = (raw: string): string => ((MATRIX_POLL_CODES as readonly string[]).includes(raw) || /^HTTP_[0-9]{3}$/.test(raw) ? raw : 'OTHER');

/** What one poll cycle of one Matrix account did. `delayMs` is how long the loop waits before the next one. */
export type MatrixTickOutcome =
  | { status: 'unknown' | 'busy' | 'elsewhere' | 'stopped'; delayMs: number }
  | { status: 'failed'; code: string; delayMs: number }
  | { status: 'lost'; delayMs: number; handled: number }
  | { status: 'polled'; delayMs: number; updates: number; handled: number; unhandled: number; failed: number; ignored: number };

/** One Matrix account in this process. */
interface MatrixSlot extends PollSlot {
  /** The registered (sending) connector this slot was made for: the slot is current only while the instance list still holds THIS object. */
  readonly sender: Connector;
  /** The polling connector, built when this process takes the lease from the token the previous owner stored; null while another process owns the account. */
  poll: MatrixConnector | null;
  /** The last token this process stored (or resumed from). */
  persisted: string | null;
  /** The token write in flight (started with each poll), settled before the cycle goes on. */
  persisting: Promise<void> | null;
  /** The run of `400` to `/sync` in a row (count and host ms of the first), or null: any other outcome ends it. */
  badRequests: { count: number; since: number } | null;
  /** Set when a token write found the lease gone: the batch in hand is dropped. */
  lost: boolean;
  unstorableTraced: boolean;
}

/** What the admin screen reads about an account of this process. */
export interface MatrixFleetStatus {
  instance: string;
  /** True when this process holds the account's poll lease now. */
  owned: boolean;
  running: boolean;
  failures: number;
  lastCode: string | null;
}

/** The state of an update handed to the router (`handled`, `unhandled`, `failed`). */
type Verdict = InboundVerdict;

/**
 * Lot C9.4 — the poll loop of the Matrix accounts the app lists (`InboundInstances`). Matrix is polled (`/sync`, long poll), not called: this fleet is the
 * Telegram fleet's pattern on the shared loop (`PollLoop`) and the shared state (`ConnectorStateStore`, `conv_connector_state`): ONE worker polls an
 * account at a time across processes (a lease in the database: a conditional UPDATE, the loser polls nothing), the resume token is stored by the owner
 * and read by the next one, the wait between cycles is the connector's own `pollHealth().nextDelayMs`, the loops follow the instance list (a new account
 * starts, a removed or replaced one stops at its next step and its lease is freed). What differs from Telegram:
 *  - the resume token is OPAQUE (the connector's `since`): it cannot be compared, so only the lease owner writes it. It is stored at the START of each poll
 *    (the connector hands it on synchronously: every batch before it was handled, by the cycle that just ended), so a crash replays at most the batch in
 *    hand — whose lines the hub dedupes by update reference — never a whole long poll;
 *  - the polling connector is built when the lease is TAKEN, from the stored token (a standby process never resumes from a stale one), after `whoami`
 *    (`checkAccount`: a token of ANOTHER account would make the bot read its own messages as a stranger's: refused, `ACCOUNT_MISMATCH`, a violation);
 *  - the registered connector (what a delivery speaks through) never polls; updates are handed to the router with it as their connector;
 *  - a token the homeserver no longer knows (`400` again and again, `STALE_AFTER_BAD_REQUESTS` in a row over `STALE_MIN_AGE_MS`) is dropped: the account primes
 *    from now, without history;
 *  - a poller kept in memory is rebuilt when the stored token is no longer the one it stored itself (another process polled in between: no replay);
 *  - `sendRefusal`: a delivery through an account whose last poll said `ACCOUNT_MISMATCH` or `TOKEN_INVALID` is refused (the shared health, no network call).
 * The access token is read by reference (`matrix.accessToken`) each time a poll connector is built: never kept here, never in a trace (codes only). Loops
 * run only on a worker process with `background` on; every process registers the senders (a reply may leave from an API process).
 */
@Injectable()
export class MatrixFleet implements OnModuleDestroy {
  /** The clock (host ms); a spec replaces it. */
  clock: () => number = Date.now;
  private readonly slots = new Map<string, MatrixSlot>();
  /** Accounts whose loop stopped because their configuration FAILS (still listed): their token is kept, until the list stops naming them. */
  private readonly retained = new Set<string>();
  private readonly loop: PollLoop<MatrixSlot, MatrixTickOutcome>;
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
  ) {
    this.loop = new PollLoop(this.slots, states, {
      channel: MATRIX,
      idleMs: options.matrixIdleMs,
      cycle: (slot) => this.cycle(slot),
      crashed: (slot) => {
        this.log.trace('conversation.matrix.poll', 'info', { instance: slot.instance, code: 'CYCLE_FAILED' });
        return { status: 'failed', code: 'CYCLE_FAILED', delayMs: options.matrixIdleMs };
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

  /** Stops every loop and frees every lease (another worker takes the accounts at once). Accounts stay known. */
  async stop(): Promise<void> {
    await this.loop.stop();
  }

  /** Starts the loops of every known account (what `begin` does on a worker; a spec calls it to run the real loop). */
  start(): void {
    this.loop.start();
  }

  /** Makes the accounts of this process exactly the running Matrix instances: removes the gone or replaced, adds the new. One pass at a time. */
  reconcile(): Promise<void> {
    this.reconciling = this.reconciling.then(() => this.apply()).catch(() => undefined);
    return this.reconciling;
  }

  /** The accounts of this process and their health (this process's view; the shared one is `ConnectorStateStore.stateOf`). */
  status(): MatrixFleetStatus[] {
    return [...this.slots.values()].map((slot) => {
      const health: PollHealth | null = slot.poll?.pollHealth() ?? null;
      return { instance: slot.instance, owned: slot.owned, running: !slot.stopped && this.loop.polling, failures: health?.failures ?? 0, lastCode: health?.lastCode ?? null };
    });
  }

  /** One poll cycle of one account (the loop calls it; a spec drives it directly). Never throws. */
  async tick(instance: string): Promise<MatrixTickOutcome> {
    return this.loop.tick(instance);
  }

  /** The lease owner of a known account (for a spec), or undefined. */
  leaseOwnerOf(instance: string): string | undefined {
    return this.slots.get(instance)?.owner;
  }

  /**
   * The code to refuse a send through `instance` with, or null (lot C9.4, RB3 L3): the account's last poll — in the shared state, whichever process polled —
   * said its token is another account's (`ACCOUNT_MISMATCH`) or refused (`TOKEN_INVALID`). A mismatch the poller has not seen yet is caught by the check made
   * when the instance is rebuilt on a new token reference (`InboundInstances.verifiedAt`): a health older than that check is the previous token's. A read of
   * the shared row, never a call to the homeserver.
   */
  async sendRefusal(instance: string): Promise<string | null> {
    const row = await this.states.stateOf(MATRIX, instance);
    if (row === null || row.lastCode === null || !ACCOUNT_REFUSED_CODES.has(row.lastCode)) return null;
    const verifiedAt = this.instances.get(MATRIX, instance)?.verifiedAt;
    return verifiedAt !== undefined && (row.lastPolledAt ?? 0) <= verifiedAt ? null : row.lastCode;
  }

  private async apply(): Promise<void> {
    for (const slot of [...this.slots.values()]) {
      if (!this.isCurrent(slot)) await this.drop(slot);
    }
    for (const running of this.instances.list(MATRIX)) {
      if (!this.slots.has(running.instance)) this.add(running.instance, running.connector);
    }
    for (const instance of [...this.retained]) {
      if (this.slots.has(instance) || !this.isListed(instance)) await this.release(instance);
    }
  }

  private isListed(instance: string): boolean {
    return this.instances.status().some((status) => status.channel === MATRIX && status.instance === instance);
  }

  /** An account that is no longer retained: forgotten (its token) unless it is back in the fleet. */
  private async release(instance: string): Promise<void> {
    this.retained.delete(instance);
    if (!this.slots.has(instance) && !this.isListed(instance)) await this.states.forget(MATRIX, instance).catch(() => undefined);
  }

  private add(instance: string, sender: Connector): void {
    const slot: MatrixSlot = { instance, sender, owner: randomUUID(), poll: null, persisted: null, persisting: null, badRequests: null, lost: false, unstorableTraced: false, busy: false, owned: false, stopped: false, releaseOnIdle: false, inflight: null, timer: null };
    this.slots.set(instance, slot);
    if (this.loop.polling) this.loop.schedule(slot, 0);
  }

  /** The account is gone (removed from the list, or its connector replaced): its loop stops, its lease is freed, its token forgotten when the list no longer names it at all. */
  private async drop(slot: MatrixSlot): Promise<void> {
    if (this.slots.get(slot.instance) === slot) this.slots.delete(slot.instance);
    await this.loop.retire(slot);
    // A configuration that merely FAILS now (its secret unreadable) is still listed: its token stays. An account removed on purpose starts afresh if it comes back.
    if (this.isListed(slot.instance)) this.retained.add(slot.instance);
    else await this.release(slot.instance);
  }

  /** True while the instance list still holds the very connector this slot was made for. */
  private isCurrent(slot: MatrixSlot): boolean {
    return this.instances.get(MATRIX, slot.instance)?.connector === slot.sender;
  }

  private parseContext(): ParseContext {
    return { t: this.clock(), refOf: this.keys.refHasher().forChannel(MATRIX) };
  }

  private async cycle(slot: MatrixSlot): Promise<MatrixTickOutcome> {
    if (!this.isCurrent(slot)) return this.gone(slot);
    const owned = await this.states.tryLease(MATRIX, slot.instance, slot.owner, this.clock(), this.options.matrixLeaseMs);
    slot.owned = owned;
    if (!owned) {
      // Another process polls: what this one had built resumes from a token that is stale by the time it takes the lease. Built afresh then.
      [slot.poll, slot.badRequests] = [null, null];
      return { status: 'elsewhere', delayMs: this.options.matrixIdleMs };
    }
    if (slot.poll !== null && (await this.tokenMoved(slot))) slot.poll = null;
    if (slot.poll === null) {
      const refused = await this.startPoller(slot);
      if (refused !== null) return refused;
    }
    return this.poll(slot, slot.poll as MatrixConnector);
  }

  /**
   * True when the stored token is not the one this process stored (or resumed from): another process owned the account in between — a lease that ran out
   * during a failing stretch is retaken here without `tryLease` ever answering « elsewhere » — and the poller in memory would replay the batches it handled.
   * The poller is kept across failed polls on purpose (its backoff and its failure count are its own).
   */
  private async tokenMoved(slot: MatrixSlot): Promise<boolean> {
    return (await this.states.tokenOf(MATRIX, slot.instance)) !== slot.persisted;
  }

  private async gone(slot: MatrixSlot): Promise<MatrixTickOutcome> {
    await this.drop(slot);
    return { status: 'stopped', delayMs: this.options.matrixIdleMs };
  }

  /**
   * Builds the polling connector from the stored token and checks the account (`whoami`): null when the poll may go on, else the failed outcome (reported,
   * traced by code). The token is not even sent anywhere before the account is the configured one.
   */
  private async startPoller(slot: MatrixSlot): Promise<MatrixTickOutcome | null> {
    const since = await this.states.tokenOf(MATRIX, slot.instance);
    const built = await this.instances.matrixPollConnector(slot.instance, since);
    if (built.ok === false) return this.failedStart(slot, built.code);
    const account = await built.connector.checkAccount();
    if (account.status !== 'sent') return this.failedStart(slot, account.code ?? 'POLL_FAILED');
    [slot.poll, slot.persisted, slot.lost, slot.badRequests] = [built.connector, since, false, null];
    return null;
  }

  private async failedStart(slot: MatrixSlot, raw: string): Promise<MatrixTickOutcome> {
    const code = pollCodeOf(raw);
    slot.badRequests = null;
    await this.states.report(MATRIX, slot.instance, slot.owner, { failures: 1, lastCode: code }, this.clock());
    // An account whose token is refused or belongs to ANOTHER account is the operator's to fix: a violation.
    this.log.trace('conversation.matrix.poll', code === 'TOKEN_INVALID' || code === 'ACCOUNT_MISMATCH' ? 'violation' : 'info', { instance: slot.instance, code, failures: 1 });
    return { status: 'failed', code, delayMs: this.options.matrixIdleMs };
  }

  private async poll(slot: MatrixSlot, poll: MatrixConnector): Promise<MatrixTickOutcome> {
    const senders = new Map<string, string>();
    const result = await ingestPolled(this.persistingPoller(slot, poll, senders), { context: this.parseContext(), tracer: connectorTracerOf(this.log) });
    await slot.persisting;
    const health = poll.pollHealth();
    if (slot.lost) return this.lost(slot, 0);
    if (result.ok === false) return this.failed(slot, result.detail ?? result.code, health);
    if (!(await this.states.renew(MATRIX, slot.instance, slot.owner, this.clock(), this.options.matrixLeaseMs))) return this.lost(slot, 0);
    return this.process(slot, result.updates, health, senders);
  }

  /**
   * The connector `ingestPolled` polls: the real one, whose `poll` also writes the resume token. The connector moves its token on SYNCHRONOUSLY when a poll
   * starts (everything before it was handed on and, by this very cycle, handled), so the write begins at once, beside the long poll.
   */
  private persistingPoller(slot: MatrixSlot, poll: MatrixConnector, senders: Map<string, string>): Connector {
    return new Proxy(poll, {
      get: (target, property) => {
        if (property === 'poll') {
          return () => {
            const batch = target.poll();
            slot.persisting = this.persist(slot, target.since);
            return batch.then((body) => (this.noteLongSenders(body, senders), body));
          };
        }
        const value: unknown = Reflect.get(target, property, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    }) as Connector;
  }

  /**
   * The senders of the batch whose user id is past the connector's label cap (64 characters, 255 bytes at most by the spec), by the keyed reference the connector
   * gives their messages: the host restores their label (`withSenderLabel`), so a link made by such a person keeps her user id as its candidate peer. Never traced.
   */
  private noteLongSenders(batch: MatrixBatch, senders: Map<string, string>): void {
    const refOf = this.parseContext().refOf;
    for (const { event } of batch.events) {
      const sender = typeof event === 'object' && event !== null ? (event as { sender?: unknown }).sender : undefined;
      if (typeof sender === 'string' && sender.length > CONNECTOR_LABEL_MAX && isUserId(sender)) senders.set(refOf(sender), sender);
    }
  }

  /** Stores the token the connector resumes from (owner only, renewing the lease). A write that finds the lease gone marks the batch to drop. Never throws. */
  private async persist(slot: MatrixSlot, token: string | null): Promise<void> {
    if (token === null || token === slot.persisted) return;
    if (!isSaneToken(token)) {
      if (!slot.unstorableTraced) this.log.trace('conversation.matrix.poll', 'info', { instance: slot.instance, code: 'TOKEN_UNSTORABLE' });
      slot.unstorableTraced = true;
      return;
    }
    try {
      if (await this.states.advanceToken(MATRIX, slot.instance, slot.owner, token, this.clock(), this.options.matrixLeaseMs)) slot.persisted = token;
      else slot.lost = true;
    } catch {
      this.log.trace('conversation.matrix.poll', 'info', { instance: slot.instance, code: 'TOKEN_NOT_STORED' });
    }
  }

  private async failed(slot: MatrixSlot, raw: string, health: PollHealth): Promise<MatrixTickOutcome> {
    const code = pollCodeOf(raw);
    await this.states.report(MATRIX, slot.instance, slot.owner, { failures: health.failures, lastCode: code }, this.clock());
    // A refused token of the account is something to act on (the same for every person); a homeserver that is down is not.
    this.log.trace('conversation.matrix.poll', code === 'TOKEN_INVALID' ? 'violation' : 'info', { instance: slot.instance, code, failures: health.failures });
    this.noteBadRequest(slot, code);
    await this.dropStaleToken(slot);
    return { status: 'failed', code, delayMs: health.nextDelayMs };
  }

  /** Counts `400` to `/sync` in a row; any other failure ends the run. */
  private noteBadRequest(slot: MatrixSlot, code: string): void {
    slot.badRequests = code === BAD_REQUEST_CODE ? { count: (slot.badRequests?.count ?? 0) + 1, since: slot.badRequests?.since ?? this.clock() } : null;
  }

  /** `400` on a token the host resumed from, `STALE_AFTER_BAD_REQUESTS` in a row over `STALE_MIN_AGE_MS`: the homeserver does not know it. Dropped (here and in the store), the poll primes from now. */
  private async dropStaleToken(slot: MatrixSlot): Promise<void> {
    const run = slot.badRequests;
    if (run === null || run.count < STALE_AFTER_BAD_REQUESTS || this.clock() - run.since < STALE_MIN_AGE_MS || slot.persisted === null) return;
    await this.states.clearToken(MATRIX, slot.instance, slot.owner, this.clock());
    [slot.poll, slot.badRequests] = [null, null];
    this.log.trace('conversation.matrix.poll', 'info', { instance: slot.instance, code: 'SINCE_RESET', failures: run.count });
  }

  /** The lease is gone: the batch in hand is dropped, the poll connector too (the next owner resumes from what it stored; a later takeover here builds afresh). */
  private lost(slot: MatrixSlot, handled: number): MatrixTickOutcome {
    [slot.owned, slot.poll, slot.badRequests] = [false, null, null];
    if (slot.stopped) return { status: 'stopped', delayMs: this.options.matrixIdleMs };
    this.log.trace('conversation.matrix.poll', 'violation', { instance: slot.instance, code: 'LEASE_LOST', handled });
    return { status: 'lost', delayMs: this.options.matrixIdleMs, handled };
  }

  private async process(slot: MatrixSlot, updates: readonly IngestedUpdate[], health: PollHealth, senders: ReadonlyMap<string, string>): Promise<MatrixTickOutcome> {
    const context = this.router.contextFor(MATRIX, slot.sender as Connector, 'sync', this.clock());
    const tally = { handled: 0, unhandled: 0, failed: 0, ignored: 0 };
    for (const polled of updates) {
      const update = withSenderLabel(polled, senders);
      if (slot.stopped || !this.isCurrent(slot) || !(await this.states.renew(MATRIX, slot.instance, slot.owner, this.clock(), this.options.matrixLeaseMs))) return this.lost(slot, tally.handled);
      if (update.type === 'ignored') this.ignore(slot, update.code, tally);
      else tally[await this.dispatch(update, context)] += 1;
    }
    slot.badRequests = null;
    await this.states.report(MATRIX, slot.instance, slot.owner, { failures: 0, lastCode: null }, this.clock());
    if (updates.length > 0) this.log.trace('conversation.matrix.poll', 'ok', { instance: slot.instance, updates: updates.length, ...tally });
    return { status: 'polled', delayMs: health.nextDelayMs, updates: updates.length, ...tally };
  }

  /** The bot's own events (every message it sent comes back in `/sync`) are counted, never traced one by one. */
  private ignore(slot: MatrixSlot, code: string, tally: { ignored: number }): void {
    tally.ignored += 1;
    if (code !== 'OWN_EVENT') traceChannel(this.log, MATRIX, 'inbound', 'info', { code: `IGNORED_${code}`.slice(0, 64), instance: slot.instance });
  }

  private async dispatch(update: IngestedUpdate, context: ReturnType<InboundUpdateRouter['contextFor']>): Promise<Verdict> {
    return this.router.dispatch(update, context);
  }
}
