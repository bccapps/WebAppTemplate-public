/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable } from '@nestjs/common';
import type { SignalConnector } from '../core/connectors/signal/cjs';
import { CONVERSATION_LOG, type ConversationLog } from '../ports';
import { ConnectorStateStore } from '../telegram/ConnectorStateStore';

const SIGNAL = 'signal';

/** What an administrator sees: whether a captcha challenge is pending for the account and since when (host ms) — never the challenge token. */
export interface SignalChallengeView {
  pending: boolean;
  since: number | null;
}

/** What a connector is built with: the persisted state and the hook that persists its changes (`onChallenge(false)` writes nothing: only the administrator lifts a challenge). */
export interface SignalChallengeHooks {
  initialChallenge: boolean;
  onChallenge: (active: boolean) => Promise<void>;
}

/**
 * The PERSISTENT captcha-challenge flag of the Signal account (lot C9.6, EXPERIMENTAL). The connector's own guard (`PROOF_REQUIRED` stops every send) lives in ONE connector
 * object and used to end with it; here it is a boolean and the time it was raised in `conv_connector_state.challenge_at` (the per-instance state every process shares;
 * no new table): `onChallenge(true)` persists it, a connector built later starts from it (`initialChallenge`), and ONLY an administrator's explicit action ends it
 * (`clear`: persisted false by a compare-and-set on the time that was read, then `clearChallenge()` on every live connector of THIS process). `onChallenge(false)` — what a
 * connector says when it was cleared — writes NOTHING: both ways to a clear (`clear`, `reconcile`) already persisted it or read it.
 *
 * Writes of one instance are SERIALISED in this process (`serial`): a raise whose write is in flight cannot interleave with a clear or a reconcile read. Several processes: each
 * reads the flag when it builds a connector; the process that polls also re-reads it, at most once per poll cycle and only while one of its connectors is blocked (`reconcile`).
 * When the database says « not pending » there, the flag is either gone because an administrator cleared it through another process (the connectors of this process are cleared
 * too: `CLEARED_ELSEWHERE`) or was NEVER persisted because this process's raise failed (`PERSIST_FAILED`): then it is raised again (`RE_RAISED`), never lifted. A process that only
 * sends picks up a change made elsewhere at its next rebuild (the connector has no way to be told a challenge arose in another process): the limit is documented, not hidden.
 * No trace carries a token or a number: the instance label and a fixed code only.
 */
@Injectable()
export class SignalChallenges {
  /** The clock (host ms); a spec replaces it. */
  clock: () => number = Date.now;
  private readonly live = new Map<string, Set<SignalConnector>>();
  /** Instances whose last raise failed to persist in THIS process: their connectors are blocked with nothing in the database behind them. */
  private readonly unpersisted = new Set<string>();
  private readonly queues = new Map<string, Promise<unknown>>();

  constructor(
    private readonly states: ConnectorStateStore,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
  ) {}

  /** The persisted state of the account (a read failure throws: a connector is then not built — `SETUP_FAILED`, tried again at the next sync — rather than started unguarded). */
  async stateOf(instance: string): Promise<SignalChallengeView> {
    return this.states.challengeOf(SIGNAL, instance);
  }

  /** The options a connector of `instance` is built with. A restored challenge is traced (info, instance and code only). */
  async hooksFor(instance: string): Promise<SignalChallengeHooks> {
    const { pending } = await this.stateOf(instance);
    if (pending) this.trace('info', { code: 'RESTORED', instance });
    return { initialChallenge: pending, onChallenge: (active) => (active ? this.raise(instance) : Promise.resolve()) };
  }

  /** Remembers a live connector of `instance` (a send line or the poll line) so an administrator's clear reaches it; returns the function that forgets it (the line is closed). */
  track(instance: string, connector: SignalConnector): () => void {
    const set = this.live.get(instance) ?? new Set<SignalConnector>();
    set.add(connector);
    this.live.set(instance, set);
    return () => void set.delete(connector);
  }

  /**
   * The administrator's explicit action: the persisted flag goes false — a compare-and-set on the time that was read, so a challenge raised in between by another process is NOT
   * wiped (`CLEAR_RACED`, nothing is cleared, the administrator sees it still pending and acts again) — then every live connector of this process is cleared (the sends resume).
   * True when a challenge was pending in the database or in a live connector. Audited by the caller; traced here with the instance label only. A failed read throws (the action fails visibly).
   */
  async clear(instance: string): Promise<boolean> {
    return this.serial(instance, async () => {
      const { pending, since } = await this.stateOf(instance);
      const persisted = pending && since !== null ? await this.states.clearChallenge(SIGNAL, instance, this.clock(), since) : false;
      if (pending && !persisted && (await this.stateOf(instance)).pending) {
        this.trace('info', { code: 'CLEAR_RACED', instance });
        return false;
      }
      this.unpersisted.delete(instance);
      const live = this.clearLive(instance);
      if (persisted || live) this.trace('info', { code: 'CLEARED', instance });
      return persisted || live;
    });
  }

  /**
   * Once per poll cycle on the poll process, ONLY while one of its connectors is blocked, after any raise in flight: the database says the challenge is still there (nothing to
   * do), or is gone — cleared through another process, so the connectors of this process are cleared too — or was never persisted by this process (its write failed): raised again.
   * Never throws (a failed read changes nothing).
   */
  async reconcile(instance: string): Promise<void> {
    await this.serial(instance, async () => {
      if (![...(this.live.get(instance) ?? [])].some((connector) => connector.pendingChallenge() !== null)) return;
      try {
        if ((await this.stateOf(instance)).pending) return;
        if (this.unpersisted.has(instance)) return await this.persist(instance, 'RE_RAISED');
        if (this.clearLive(instance)) this.trace('info', { code: 'CLEARED_ELSEWHERE', instance });
      } catch {
        // Nothing is changed by a read that failed: the next cycle tries again.
      }
    });
  }

  /** The check's trace: a fixed code and the instance label, nothing else. */
  private trace(outcome: 'info' | 'violation', fields: { code: string; instance: string }): void {
    this.log.trace('conversation.channel.signal.challenge', outcome, fields);
  }

  /** Runs `work` after the earlier writes of the same instance in this process (a failed earlier one does not stop it). */
  private serial<T>(instance: string, work: () => Promise<T>): Promise<T> {
    const run = (this.queues.get(instance) ?? Promise.resolve()).then(work, work);
    const settled = run.catch(() => undefined);
    this.queues.set(instance, settled);
    void settled.then(() => this.queues.get(instance) === settled && this.queues.delete(instance));
    return run;
  }

  private clearLive(instance: string): boolean {
    let cleared = false;
    for (const connector of [...(this.live.get(instance) ?? [])]) {
      if (connector.pendingChallenge() === null) continue;
      connector.clearChallenge();
      cleared = true;
    }
    return cleared;
  }

  /** The connector's `onChallenge(true)`: persists the boolean and its time (never the token), serialised. A failed write is a violation: the guard then lives in this process only, until `reconcile` raises it again. */
  private raise(instance: string): Promise<void> {
    return this.serial(instance, () => this.persist(instance, 'RAISED'));
  }

  private async persist(instance: string, code: 'RAISED' | 'RE_RAISED'): Promise<void> {
    try {
      const raised = await this.states.raiseChallenge(SIGNAL, instance, this.clock());
      this.unpersisted.delete(instance);
      this.trace(raised ? 'violation' : 'info', { code: raised ? code : 'ALREADY_RAISED', instance });
    } catch {
      this.unpersisted.add(instance);
      this.trace('violation', { code: 'PERSIST_FAILED', instance });
    }
  }
}
