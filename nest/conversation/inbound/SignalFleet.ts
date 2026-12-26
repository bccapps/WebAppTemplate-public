/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable, Optional } from '@nestjs/common';
import { InstanceRoleService } from '../../common/services/InstanceRoleService';
import type { SignalConnector } from '../core/connectors/signal/cjs';
import type { ConversationRuntimeOptions } from '../conversationOptions';
import { ConversationKeyService } from '../host/ConversationKeyService';
import { CONVERSATION_LOG, CONVERSATION_OPTIONS, type ConversationLog } from '../ports';
import { ConnectorStateStore } from '../telegram/ConnectorStateStore';
import { InboundInstances } from './InboundInstances';
import { CONVERSATION_INBOUND_OPTIONS, type InboundRuntimeOptions } from './inboundOptions';
import { InboundUpdateRouter } from './InboundUpdateRouter';
import { LineFleet, type LineBuilt, type LineFleetStatus, type LineTickOutcome } from './LineFleet';
import { SignalChallenges } from './SignalChallenges';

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

export type SignalTickOutcome = LineTickOutcome;
export type SignalFleetStatus = LineFleetStatus;

/**
 * Lot C9.6 (EXPERIMENTAL) — the poll loop of the Signal account the app lists (`InboundInstances`): the shared line fleet (`LineFleet`: the lease, the polling connector's own
 * line, the health) and what is Signal's own. `signal-cli` PUSHES what it receives and the connector's `poll()` hands over what its line to the daemon buffered, so there is NO
 * resume token:
 *  - the polling connector has its OWN connection to the daemon (a standby process never reads what a previous owner's connection already delivered), the host's configuration
 *    and both keys judged again at every lease take;
 *  - a lease lost during a batch drops the rest of it (`LEASE_LOST`, a violation, with the count): a message the daemon pushed to this connection exists nowhere else, so
 *    the loss is the price of never writing as a process that no longer owns the account — traced, never silent;
 *  - `single` account mode: a notification of ANOTHER account is dropped by the connector (the rest of its batch is handled), traced as a violation `ACCOUNT_MISMATCH`, shown as the
 *    health's `lastCode` (failures 0) and its guard stops the account's sends (both lines of an instance share it).
 * Never a number, an ACI, a text or a name in a trace: codes and the instance label only.
 */
@Injectable()
export class SignalFleet extends LineFleet<SignalConnector> {
  /** How many foreign-account notifications each polling connector had counted when last looked at (a fresh connector counts from 0): a rise is traced. */
  private readonly mismatches = new WeakMap<SignalConnector, number>();

  constructor(
    instances: InboundInstances,
    states: ConnectorStateStore,
    router: InboundUpdateRouter,
    keys: ConversationKeyService,
    @Inject(CONVERSATION_INBOUND_OPTIONS) options: InboundRuntimeOptions,
    @Inject(CONVERSATION_OPTIONS) runtime: Pick<ConversationRuntimeOptions, 'background'>,
    @Inject(CONVERSATION_LOG) log: ConversationLog,
    role: InstanceRoleService,
    /** The persistent captcha-challenge flag: re-read once per poll cycle while this process has a blocked connector. Absent = the guard stays in the connector objects. */
    @Optional() private readonly challenges?: SignalChallenges,
  ) {
    super(
      {
        channel: 'signal',
        check: 'conversation.signal.poll',
        leaseMs: options.signalLeaseMs,
        idleMs: options.signalIdleMs,
        codes: SIGNAL_POLL_CODES,
        // The socket is refused as unsafe (a folder or a file other users can write to): an operator error, the same for every person, never to be left in the dark.
        violations: new Set(['ENDPOINT_UNSAFE']),
        quiet: SIGNAL_QUIET_CODES,
        closeFirst: false,
      },
      { instances, states, router, keys, runtime, log, role },
    );
  }

  protected build(instance: string): Promise<LineBuilt<SignalConnector>> {
    return this.deps.instances.signalPollConnector(instance);
  }

  protected override async beforePoll(instance: string): Promise<void> {
    await this.challenges?.reconcile(instance);
  }

  /**
   * The daemon speaks as ANOTHER account than the configured one (`single` mode): the connector dropped those notifications (counted), kept ours, and its guard now stops the sends
   * of the account. An operator error, never left in the dark: a violation each time the count rises, with the instance label and the fixed code only.
   */
  protected override afterPoll(instance: string, poll: SignalConnector): void {
    const { accountMismatches } = poll.diagnostics();
    if (accountMismatches <= (this.mismatches.get(poll) ?? 0)) return;
    this.mismatches.set(poll, accountMismatches);
    this.trace('violation', { instance, code: 'ACCOUNT_MISMATCH', failures: 0 });
  }
}
