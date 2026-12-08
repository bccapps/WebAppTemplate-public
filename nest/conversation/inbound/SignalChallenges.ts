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

/** What a connector is built with: the persisted state and the hook that persists its changes. */
export interface SignalChallengeHooks {
  initialChallenge: boolean;
  onChallenge: (active: boolean) => Promise<void>;
}

/**
 * The PERSISTENT captcha-challenge flag of the Signal account (lot C9.6, EXPERIMENTAL). The connector's own guard (`PROOF_REQUIRED` stops every send) lives in ONE connector
 * object and used to end with it; here it is a boolean and the time it was raised in `conv_connector_state.challenge_at` (the per-instance state every process shares;
 * no new table): `onChallenge(true)` persists it, a connector built later starts from it (`initialChallenge`), and ONLY an administrator's explicit action ends it
 * (`clear`: persisted false, then `clearChallenge()` on every live connector of THIS process).
 *
 * Several processes: each reads the flag when it builds a connector; the process that polls also re-reads it, at most once per poll cycle and only while one of its
 * connectors is blocked (`reconcile`), to pick up a clear done through another process. A process that only sends picks up a change made elsewhere at its next rebuild
 * (the connector has no way to be told a challenge arose in another process): the limit is documented, not hidden. No trace carries a token or a number: the instance
 * label and a fixed code only.
 */
@Injectable()
export class SignalChallenges {
  /** The clock (host ms); a spec replaces it. */
  clock: () => number = Date.now;
  private readonly live = new Map<string, Set<SignalConnector>>();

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
    return { initialChallenge: pending, onChallenge: (active) => (active ? this.raise(instance) : this.echoClear(instance)) };
  }

  /** Remembers a live connector of `instance` (a send line or the poll line) so an administrator's clear reaches it; returns the function that forgets it (the line is closed). */
  track(instance: string, connector: SignalConnector): () => void {
    const set = this.live.get(instance) ?? new Set<SignalConnector>();
    set.add(connector);
    this.live.set(instance, set);
    return () => void set.delete(connector);
  }

  /**
   * The administrator's explicit action: the persisted flag goes false, then every live connector of this process is cleared (the sends resume). True when a challenge was
   * pending in the database or in a live connector. Audited by the caller; traced here with the instance label only.
   */
  async clear(instance: string): Promise<boolean> {
    const persisted = await this.states.clearChallenge(SIGNAL, instance, this.clock());
    const live = this.clearLive(instance);
    if (persisted || live) this.trace('info', { code: 'CLEARED', instance });
    return persisted || live;
  }

  /**
   * Once per poll cycle on the poll process, ONLY while one of its connectors is blocked: when the database says the challenge is gone (cleared through another process),
   * the connectors of this process are cleared too. Never throws (a failed read changes nothing).
   */
  async reconcile(instance: string): Promise<void> {
    const connectors = [...(this.live.get(instance) ?? [])];
    if (!connectors.some((connector) => connector.pendingChallenge() !== null)) return;
    try {
      if ((await this.stateOf(instance)).pending) return;
      if (this.clearLive(instance)) this.trace('info', { code: 'CLEARED_ELSEWHERE', instance });
    } catch {
      // Nothing is changed by a read that failed: the next cycle tries again.
    }
  }

  /** The check's trace: a fixed code and the instance label, nothing else. */
  private trace(outcome: 'info' | 'violation', fields: { code: string; instance: string }): void {
    this.log.trace('conversation.channel.signal.challenge', outcome, fields);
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

  /** The connector's `onChallenge(true)`: persists the boolean and its time (never the token). A failed write is a violation: the guard then lives in this process only. */
  private async raise(instance: string): Promise<void> {
    try {
      const raised = await this.states.raiseChallenge(SIGNAL, instance, this.clock());
      this.trace(raised ? 'violation' : 'info', { code: raised ? 'RAISED' : 'ALREADY_RAISED', instance });
    } catch {
      this.trace('violation', { code: 'PERSIST_FAILED', instance });
    }
  }

  /** The connector's `onChallenge(false)`, which only an explicit `clearChallenge()` (`clear`, `reconcile`) triggers: the flag is already false there; this keeps it false whatever the order. */
  private async echoClear(instance: string): Promise<void> {
    try {
      await this.states.clearChallenge(SIGNAL, instance, this.clock());
    } catch {
      this.trace('violation', { code: 'PERSIST_FAILED', instance });
    }
  }
}
