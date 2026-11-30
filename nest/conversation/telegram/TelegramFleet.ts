/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable, Optional, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { InstanceRoleService } from '../../common/services/InstanceRoleService';
import { ingestPolled, SecretRef, type HttpClient, type IngestedUpdate, type ParseContext } from '../core/connectors/core/cjs';
import { botIdOf, isBotToken, TelegramConnector, type FilePort, type PollHealth } from '../core/connectors/telegram/cjs';
import { ConversationConnectors } from '../host/ConversationConnectors';
import { ConversationKeyService } from '../host/ConversationKeyService';
import { ConversationSecrets } from '../host/ConversationSecrets';
import { CONVERSATION_LOG, CONVERSATION_OPTIONS, CONVERSATION_SECRET_KINDS, type ConversationLog } from '../ports';
import type { ConversationRuntimeOptions } from '../conversationOptions';
import { ConnectorStateStore } from './ConnectorStateStore';
import { connectorTracerOf } from './connectorTracer';
import { TELEGRAM_CHANNEL, updateIdOf } from './telegramConstants';
import { CONVERSATION_TELEGRAM_BOT_SOURCE, CONVERSATION_TELEGRAM_FILES, CONVERSATION_TELEGRAM_HTTP, CONVERSATION_TELEGRAM_OPTIONS, type TelegramBotSource, type TelegramBotSpec, type TelegramRuntimeOptions } from './telegramOptions';
import { TelegramUpdateRouter, updateRefOf, type TelegramUpdateContext, type UpdateVerdict } from './TelegramUpdateRouter';

export type AddRefusal = 'OPERATOR_EXISTS' | 'OPERATOR_REQUIRED' | 'TOO_MANY_BOTS' | 'ALREADY_RUNNING' | 'TOKEN_UNREADABLE' | 'TOKEN_MALFORMED' | 'IDENTITY_REFUSED' | 'REGISTER_FAILED';

export type AddResult = { ok: true; instance: string } | { ok: false; code: AddRefusal };

/** What one poll cycle of one bot did. `delayMs` is how long the loop waits before the next one. */
export type TickOutcome =
  | { status: 'unknown' | 'busy' | 'elsewhere' | 'stopped'; delayMs: number }
  | { status: 'failed'; code: string; delayMs: number }
  | { status: 'lost'; delayMs: number; handled: number }
  | { status: 'polled'; delayMs: number; updates: number; handled: number; unhandled: number; failed: number; ignored: number; skipped: number };

interface BotRuntime {
  readonly spec: TelegramBotSpec;
  readonly connector: TelegramConnector;
  readonly instance: string;
  readonly scope: 'operator' | 'user';
  /** The bot's `@username`: the spec's, else what `getMe` answered when the bot started (the link screen builds `t.me/<username>?start=<code>`). */
  readonly username: string | null;
  /** This runtime's own lease owner: a bot removed and added again (`restart`) is ANOTHER owner, so the old runtime's cycle and the new one never both hold the lease. */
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

/** What the admin screen reads about a bot of this process. */
export interface FleetBotStatus {
  instance: string;
  scope: 'operator' | 'user';
  /** True when this process holds the bot's poll lease now. */
  owned: boolean;
  running: boolean;
  failures: number;
  lastCode: string | null;
  username: string | null;
}

const MIN_DELAY_MS = 1_000;
/** How long `stop()` waits for a cycle in flight before it frees the lease anyway (a long poll cannot be cut). */
const STOP_WAIT_MS = 2_000;
/** The poll failure words the fleet reports (the connector's own, plus ours); any other word (`HTTP_<n>`) is reported as `OTHER`. */
export const POLL_CODES = ['LEASE_LOST', 'TOKEN_INVALID', 'WEBHOOK_SET', 'RATE_LIMITED', 'TELEGRAM_UNAVAILABLE', 'TIMEOUT', 'NETWORK', 'POLL_FAILED', 'POLL_BUSY', 'NOT_SUPPORTED', 'CYCLE_FAILED', 'OFFSET_STALE', 'OTHER'] as const;
const pollCodeOf = (raw: string): string => (POLL_CODES as readonly string[]).includes(raw) ? raw : 'OTHER';
const keyOf = (spec: TelegramBotSpec): string => `${spec.ownerUserId ?? 'operator'}|${spec.secretRef}`;
const scopeOf = (spec: TelegramBotSpec): 'operator' | 'user' => (spec.ownerUserId === null ? 'operator' : 'user');
/** The operator's bot first, then the personal ones by owner and reference. */
const bySyncOrder = (a: TelegramBotSpec, b: TelegramBotSpec): number =>
  Number(b.ownerUserId === null) - Number(a.ownerUserId === null) || (a.ownerUserId ?? 0) - (b.ownerUserId ?? 0) || (a.secretRef < b.secretRef ? -1 : a.secretRef > b.secretRef ? 1 : 0);

/**
 * One Telegram connector per bot, polled by ONE worker at a time across processes. The operator's bot is registered first and as the channel's
 * default, personal bots only AFTER it (`OPERATOR_REQUIRED` otherwise: with no operator bot a lone personal one would become the implicit default of
 * the channel and serve undirected deliveries), at most `maxPersonalBots`, and only when `getMe` says the token really is the bot whose id it carries
 * (`IDENTITY_REFUSED`: a forged token cannot squat another owner's bot id); a bot is added or removed at run time (`add`, `remove`, `sync`).
 *
 * Per cycle (`tick`): take or keep the bot's lease (`ConnectorStateStore`: a conditional UPDATE, the loser polls nothing), `ingestPolled`, renew the
 * lease, hand each update to the router in `update_id` order, renewing the lease BEFORE each dispatch and raising the persisted offset AFTER it (which
 * renews it too). A handler gets at most `handlerTimeoutMs` (a third of the lease): past it the update counts as failed and the batch goes on. A worker
 * that finds its lease gone stops the batch and drops it (`LEASE_LOST`, a violation; the connector forgets its pending offset so the batch is fetched
 * again, never confirmed unhandled). Updates below the stored offset (processed by a previous owner) are skipped, so a new owner never replays what the
 * old one finished. A handler that throws is isolated: that update is lost (at most once), the poll goes on. Backoff = the connector's own
 * `pollHealth().nextDelayMs`. After a week of silence Telegram restarts its update ids at random: an empty poll then drops the stored offset (and the
 * connector's), and a connector started on a stale offset starts with none.
 *
 * Tokens: read by reference through `ConversationSecrets` (`telegram.botToken`, owner checked) when a bot is added, handed to the connector as a
 * `SecretRef`, never kept here, never in a trace or an error (codes only). Loops run only on a worker process with `background` on; every process
 * registers the connectors (a reply may leave from an API process).
 */
@Injectable()
export class TelegramFleet implements OnApplicationBootstrap, OnModuleDestroy {
  /** Names this process (the lease owner of a bot is a per-runtime id, see `BotRuntime.owner`). */
  readonly workerId = randomUUID();
  /** The clock (host ms); a spec replaces it. */
  clock: () => number = Date.now;
  private readonly bots = new Map<string, BotRuntime>();
  private readonly bySpec = new Map<string, string>();
  /** The specs being started (their token is being read): two `add` of one bot, or a burst past the bound, must not both pass the admission. */
  private readonly starting = new Map<string, 'operator' | 'user'>();
  /** The bot ids being started: two different specs naming one bot (a token copied by another owner) must not both pass. */
  private readonly startingInstances = new Set<string>();
  private polling = false;
  private reconcileTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly connectors: ConversationConnectors,
    private readonly secrets: ConversationSecrets,
    private readonly states: ConnectorStateStore,
    private readonly router: TelegramUpdateRouter,
    private readonly keys: ConversationKeyService,
    @Inject(CONVERSATION_TELEGRAM_OPTIONS) private readonly options: TelegramRuntimeOptions,
    @Inject(CONVERSATION_OPTIONS) private readonly runtime: Pick<ConversationRuntimeOptions, 'background'>,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
    private readonly role: InstanceRoleService,
    @Inject(CONVERSATION_TELEGRAM_HTTP) private readonly http: HttpClient,
    @Optional() @Inject(CONVERSATION_TELEGRAM_FILES) private readonly files: FilePort | null,
    @Optional() @Inject(CONVERSATION_TELEGRAM_BOT_SOURCE) private readonly source: TelegramBotSource | null,
  ) {}

  onApplicationBootstrap(): void {
    // `background` gates the poll LOOPS only: the bots are registered whenever the app lists them (a reply may leave from any process).
    this.polling = this.runtime.background && this.role.isWorker();
    if (this.source === null) return;
    const loop = (): void => {
      void this.syncFromSource().finally(() => {
        if (this.reconcileTimer === null) return;
        this.reconcileTimer = setTimeout(loop, this.options.reconcileMs);
        this.reconcileTimer.unref?.();
      });
    };
    this.reconcileTimer = setTimeout(loop, 0);
    this.reconcileTimer.unref?.();
  }

  async onModuleDestroy(): Promise<void> {
    this.polling = false;
    if (this.reconcileTimer !== null) clearTimeout(this.reconcileTimer);
    this.reconcileTimer = null;
    await this.stop();
  }

  /** Stops every loop and frees every lease (another worker takes the bots at once). Bots stay registered. */
  async stop(): Promise<void> {
    this.polling = false;
    await Promise.all(
      [...this.bots.values()].map(async (bot) => {
        bot.stopped = true;
        if (bot.timer !== null) clearTimeout(bot.timer);
        bot.timer = null;
        await this.settle(bot, STOP_WAIT_MS);
        await this.releaseLease(bot);
      }),
    );
  }

  /** Waits (at most `capMs`) for the cycle in flight of a bot that was told to stop: it sees `stopped` at its next step. */
  private async settle(bot: BotRuntime, capMs: number): Promise<void> {
    if (bot.inflight === null) return;
    let timer: NodeJS.Timeout | undefined;
    const cap = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, capMs);
      timer.unref?.();
    });
    await Promise.race([bot.inflight.catch(() => undefined), cap]);
    clearTimeout(timer);
  }

  /** Frees the bot's lease now, or as soon as the cycle in flight ends (it still polls under it: freeing it earlier would let a new runtime poll too). */
  private async releaseLease(bot: BotRuntime): Promise<void> {
    if (bot.busy) bot.releaseOnIdle = true;
    else await this.states.release(TELEGRAM_CHANNEL, bot.instance, bot.owner).catch(() => undefined);
  }

  /** Starts the loops of every registered bot (what `onApplicationBootstrap` does on a worker; a spec calls it to run the real loop). */
  start(): void {
    this.polling = true;
    for (const bot of this.bots.values()) {
      bot.stopped = false;
      if (bot.timer === null) this.schedule(bot, 0);
    }
  }

  /** Reads the app's list and reconciles; a failing source is traced and changes nothing. */
  async syncFromSource(): Promise<void> {
    if (this.source === null) return;
    try {
      await this.sync(await this.source.list());
    } catch {
      this.log.trace('conversation.telegram.bot', 'info', { code: 'SOURCE_FAILED' });
    }
  }

  /**
   * Makes the running bots exactly `specs`: removes the missing, adds the new, the operator's first and the personal ones after it in a fixed order
   * (owner, then reference: every process gives a bot id named by two specs to the same one). The operator's bot failing to start (not merely already
   * running) means NO personal bot is started in this pass (`OPERATOR_REQUIRED`, traced by `add`): they are tried again at the next one.
   */
  async sync(specs: readonly TelegramBotSpec[]): Promise<{ added: number; removed: number; refused: number }> {
    const wanted = new Set(specs.map(keyOf));
    let removed = 0;
    for (const [key, instance] of [...this.bySpec.entries()]) {
      if (!wanted.has(key) && (await this.remove(instance))) removed += 1;
    }
    let added = 0;
    let refused = 0;
    for (const spec of [...specs].sort(bySyncOrder)) {
      if (this.bySpec.has(keyOf(spec))) continue;
      if ((await this.add(spec)).ok) added += 1;
      else refused += 1;
    }
    return { added, removed, refused };
  }

  /**
   * Starts one bot: reads its token by reference, builds its connector (offset resumed from the shared state unless stale), checks a personal bot's
   * identity with `getMe`, registers it (the operator's as the channel default) and, on a polling worker, schedules its loop. Never throws for an
   * expected refusal: the result carries a code.
   */
  async add(spec: TelegramBotSpec): Promise<AddResult> {
    const scope = scopeOf(spec);
    const refusal = this.admission(spec, scope);
    if (refusal !== null) return this.refuse(scope, refusal);
    this.starting.set(keyOf(spec), scope);
    try {
      return await this.startBot(spec, scope);
    } finally {
      this.starting.delete(keyOf(spec));
    }
  }

  private async startBot(spec: TelegramBotSpec, scope: 'operator' | 'user'): Promise<AddResult> {
    const token = await this.reveal(spec);
    if (token === null) return this.refuse(scope, 'TOKEN_UNREADABLE');
    const instance = botIdOf(token);
    if (!isBotToken(token) || instance === null) return this.refuse(scope, 'TOKEN_MALFORMED');
    if (this.bots.has(instance) || this.startingInstances.has(instance)) return this.refuse(scope, 'ALREADY_RUNNING');
    this.startingInstances.add(instance);
    try {
      const connector = await this.buildConnector(token, instance);
      const me = await connector.getMe();
      // A personal bot's token must be accepted by Telegram as the very bot whose id it names (a made-up `<id>:<garbage>` is refused: it cannot hold
      // another owner's id). The operator's bot starts whatever `getMe` says (a bad token shows in its poll state); its `@username` comes from it.
      if (scope === 'user' && !me.ok) return this.refuse(scope, 'IDENTITY_REFUSED');
      return this.register(spec, scope, connector, instance, spec.username ?? (me.ok ? me.username : null));
    } finally {
      this.startingInstances.delete(instance);
    }
  }

  private async buildConnector(token: string, instance: string): Promise<TelegramConnector> {
    return new TelegramConnector({
      token: new SecretRef(token),
      http: this.http,
      offset: await this.states.resumeOffsetOf(TELEGRAM_CHANNEL, instance, this.clock(), this.options.offsetStaleMs),
      tracer: connectorTracerOf(this.log),
      ...(this.files === null ? {} : { files: this.files }),
    });
  }

  private register(spec: TelegramBotSpec, scope: 'operator' | 'user', connector: TelegramConnector, instance: string, username: string | null): AddResult {
    try {
      this.connectors.register(connector, scope === 'operator' ? { default: true } : undefined);
    } catch {
      return this.refuse(scope, 'REGISTER_FAILED');
    }
    const bot: BotRuntime = { spec, connector, instance, scope, username, owner: randomUUID(), busy: false, owned: false, stopped: false, releaseOnIdle: false, inflight: null, timer: null };
    this.bots.set(instance, bot);
    this.bySpec.set(keyOf(spec), instance);
    this.log.trace('conversation.telegram.bot', 'ok', { instance, scope, code: 'ADDED' });
    if (this.polling) this.schedule(bot, 0);
    return { ok: true, instance };
  }

  /**
   * Stops and unregisters a bot (the default is NOT handed to another: the registry fails closed). `forget` also drops its offset and health. A cycle in
   * flight finishes under its own lease owner and frees the lease itself, so a bot added again meanwhile never polls beside it.
   */
  async remove(instance: string, options: { forget?: boolean } = {}): Promise<boolean> {
    const bot = this.bots.get(instance);
    if (bot === undefined) return false;
    bot.stopped = true;
    if (bot.timer !== null) clearTimeout(bot.timer);
    this.bots.delete(instance);
    this.bySpec.delete(keyOf(bot.spec));
    this.connectors.unregister(TELEGRAM_CHANNEL, instance);
    await this.releaseLease(bot);
    if (options.forget === true) await this.states.forget(TELEGRAM_CHANNEL, instance);
    this.log.trace('conversation.telegram.bot', 'ok', { instance, scope: bot.scope, code: 'REMOVED' });
    return true;
  }

  /** The bot is gone and replaced by the same spec (its token was rotated in the store): remove, then add again. */
  async restart(instance: string): Promise<AddResult | null> {
    const bot = this.bots.get(instance);
    if (bot === undefined) return null;
    await this.remove(instance);
    return this.add(bot.spec);
  }

  /** The spec a running bot was started from (who owns it, its `@username`), or undefined. */
  specOf(instance: string): TelegramBotSpec | undefined {
    return this.bots.get(instance)?.spec;
  }

  /** The bots of this process and their health. */
  status(): FleetBotStatus[] {
    return [...this.bots.values()].map((bot) => {
      const health: PollHealth = bot.connector.pollHealth();
      return { instance: bot.instance, scope: bot.scope, owned: bot.owned, running: !bot.stopped && this.polling, failures: health.failures, lastCode: health.lastCode, username: bot.username };
    });
  }

  /** One poll cycle of one bot (the loop calls it; a spec drives it directly). Never throws. */
  async tick(instance: string): Promise<TickOutcome> {
    const bot = this.bots.get(instance);
    if (bot === undefined) return { status: 'unknown', delayMs: this.options.idleMs };
    if (bot.busy) return { status: 'busy', delayMs: MIN_DELAY_MS };
    if (bot.stopped) return { status: 'stopped', delayMs: this.options.idleMs };
    bot.busy = true;
    const running = this.guardedCycle(bot);
    bot.inflight = running;
    return running;
  }

  private async guardedCycle(bot: BotRuntime): Promise<TickOutcome> {
    const { instance } = bot;
    try {
      return await this.cycle(bot);
    } catch {
      this.log.trace('conversation.connector.poll', 'info', { instance, scope: bot.scope, code: 'CYCLE_FAILED' });
      return { status: 'failed', code: 'CYCLE_FAILED', delayMs: this.options.idleMs };
    } finally {
      bot.busy = false;
      bot.inflight = null;
      if (bot.releaseOnIdle && bot.stopped) await this.states.release(TELEGRAM_CHANNEL, bot.instance, bot.owner).catch(() => undefined);
      bot.releaseOnIdle = false;
    }
  }

  /** The lease owner of a running bot (for a spec), or undefined. */
  leaseOwnerOf(instance: string): string | undefined {
    return this.bots.get(instance)?.owner;
  }

  private admission(spec: TelegramBotSpec, scope: 'operator' | 'user'): AddRefusal | null {
    if (this.bySpec.has(keyOf(spec)) || this.starting.has(keyOf(spec))) return 'ALREADY_RUNNING';
    const scopes = [...[...this.bots.values()].map((bot) => bot.scope), ...this.starting.values()];
    if (scope === 'operator' && scopes.includes('operator')) return 'OPERATOR_EXISTS';
    if (scope === 'user' && ![...this.bots.values()].some((bot) => bot.scope === 'operator')) return 'OPERATOR_REQUIRED';
    if (scope === 'user' && scopes.filter((known) => known === 'user').length >= this.options.maxPersonalBots) return 'TOO_MANY_BOTS';
    return null;
  }

  private refuse(scope: 'operator' | 'user', code: AddRefusal): AddResult {
    this.log.trace('conversation.telegram.bot', code === 'REGISTER_FAILED' ? 'violation' : 'info', { scope, code });
    return { ok: false, code };
  }

  /** The token, or null when the store refuses (another owner, unknown reference, wrong purpose…): the cause is a code in the secret trace, never here. */
  private async reveal(spec: TelegramBotSpec): Promise<string | null> {
    try {
      return await this.secrets.reveal(spec.secretRef, spec.ownerUserId, CONVERSATION_SECRET_KINDS.telegramBotToken);
    } catch {
      return null;
    }
  }

  private schedule(bot: BotRuntime, delayMs: number): void {
    if (bot.stopped || !this.polling) return;
    bot.timer = setTimeout(() => void this.run(bot), delayMs);
    bot.timer.unref?.();
  }

  private async run(bot: BotRuntime): Promise<void> {
    bot.timer = null;
    const outcome = await this.tick(bot.instance);
    this.schedule(bot, Math.max(MIN_DELAY_MS, outcome.delayMs));
  }

  private parseContext(): ParseContext {
    return { t: this.clock(), refOf: this.keys.refHasher().forChannel(TELEGRAM_CHANNEL) };
  }

  private async cycle(bot: BotRuntime): Promise<TickOutcome> {
    const { instance, connector } = bot;
    const owned = await this.states.tryLease(TELEGRAM_CHANNEL, instance, bot.owner, this.clock(), this.options.leaseMs);
    bot.owned = owned;
    if (!owned) return { status: 'elsewhere', delayMs: this.options.idleMs };
    const stored = await this.states.resumeOffsetOf(TELEGRAM_CHANNEL, instance, this.clock(), this.options.offsetStaleMs);
    const result = await ingestPolled(connector, { context: this.parseContext(), tracer: connectorTracerOf(this.log) });
    const health = connector.pollHealth();
    if (result.ok === false) return this.failed(bot, result.detail ?? result.code, health);
    if (!(await this.states.renew(TELEGRAM_CHANNEL, instance, bot.owner, this.clock(), this.options.leaseMs))) return this.lost(bot, 0);
    if (result.updates.length === 0) await this.dropStaleOffset(bot);
    return this.process(bot, result.updates, stored, health);
  }

  /**
   * After an empty poll nothing is pending: a stored offset whose last handled update is older than `offsetStaleMs` is dropped, in the store (owner
   * only) AND in the connector, so the next `getUpdates` carries none (Telegram may have restarted its ids below it).
   */
  private async dropStaleOffset(bot: BotRuntime): Promise<void> {
    if (!(await this.states.clearStaleOffset(TELEGRAM_CHANNEL, bot.instance, bot.owner, this.clock(), this.options.offsetStaleMs))) return;
    bot.connector.resetOffset();
    this.log.trace('conversation.connector.poll', 'info', { instance: bot.instance, scope: bot.scope, code: 'OFFSET_STALE' });
  }

  private async failed(bot: BotRuntime, raw: string, health: PollHealth): Promise<TickOutcome> {
    const code = pollCodeOf(raw);
    await this.states.report(TELEGRAM_CHANNEL, bot.instance, bot.owner, { failures: health.failures, lastCode: code }, this.clock());
    // A refused token of the OPERATOR's bot is something to act on; a user's revoked bot is expected now and then.
    this.log.trace('conversation.connector.poll', code === 'TOKEN_INVALID' && bot.scope === 'operator' ? 'violation' : 'info', { instance: bot.instance, scope: bot.scope, code, failures: health.failures });
    return { status: 'failed', code, delayMs: health.nextDelayMs };
  }

  /**
   * The lease is gone: the batch in hand is dropped. The connector forgets its pending offset with it (it would otherwise confirm the batch to Telegram
   * on the next poll, should this worker take the lease back, although nobody handled it): the next poll fetches it again, and the stored offset skips
   * what another owner finished.
   */
  private lost(bot: BotRuntime, handled: number): TickOutcome {
    bot.owned = false;
    bot.connector.resetOffset();
    if (bot.stopped) return { status: 'stopped', delayMs: this.options.idleMs };
    this.log.trace('conversation.connector.poll', 'violation', { instance: bot.instance, scope: bot.scope, code: 'LEASE_LOST', handled });
    return { status: 'lost', delayMs: this.options.idleMs, handled };
  }

  private async process(bot: BotRuntime, updates: readonly IngestedUpdate[], stored: number | null, health: PollHealth): Promise<TickOutcome> {
    const context = this.router.contextFor(bot.connector, this.clock());
    const tally = { handled: 0, unhandled: 0, failed: 0, ignored: 0, skipped: 0 };
    for (const update of updates) {
      const id = updateIdOf(updateRefOf(update));
      if (id !== null && stored !== null && id < stored) {
        tally.skipped += 1;
        continue;
      }
      if (bot.stopped || !(await this.states.renew(TELEGRAM_CHANNEL, bot.instance, bot.owner, this.clock(), this.options.leaseMs))) return this.lost(bot, tally.handled);
      if (update.type === 'ignored') tally.ignored += 1;
      else tally[await this.dispatchBounded(bot, update, context)] += 1;
      if (id !== null && !(await this.states.advance(TELEGRAM_CHANNEL, bot.instance, bot.owner, id + 1, this.clock(), this.options.leaseMs, this.options.offsetStaleMs))) return this.lost(bot, tally.handled);
    }
    await this.states.report(TELEGRAM_CHANNEL, bot.instance, bot.owner, { failures: 0, lastCode: null }, this.clock());
    if (updates.length > 0) this.log.trace('conversation.connector.poll', 'ok', { instance: bot.instance, scope: bot.scope, updates: updates.length, ...tally });
    return { status: 'polled', delayMs: health.nextDelayMs, updates: updates.length, ...tally };
  }

  /** The router's verdict, or `failed` when the app's handlers took longer than `handlerTimeoutMs` (they keep running; the lease must not wait for them). */
  private async dispatchBounded(bot: BotRuntime, update: IngestedUpdate, context: TelegramUpdateContext): Promise<UpdateVerdict> {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<'late'>((resolve) => {
      timer = setTimeout(() => resolve('late'), this.options.handlerTimeoutMs);
    });
    try {
      const verdict = await Promise.race([this.router.dispatch(update, context), late]);
      if (verdict !== 'late') return verdict;
      this.log.trace('conversation.telegram.update', 'violation', { instance: bot.instance, code: 'HANDLER_TIMEOUT' });
      return 'failed';
    } finally {
      clearTimeout(timer);
    }
  }
}
