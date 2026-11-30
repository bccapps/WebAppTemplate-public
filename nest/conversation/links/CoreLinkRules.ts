/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable } from '@nestjs/common';
import { util } from '../core/facade/cjs';
import type { ChannelIdentity, LinkOutcome, LinkPolicy, PendingLink } from '../core/types';
import type { LoadedCore } from '../host/loadConversationCore';
import { CONVERSATION_CORE } from '../ports';

export interface IssueInput {
  policy: LinkPolicy;
  now: number;
  channel: string;
  participantId: string;
  linkId: string;
  pending: PendingLink[];
}

export interface RedeemInput {
  policy: LinkPolicy;
  now: number;
  channel: string;
  ref: string;
  pending?: PendingLink;
  owner?: string;
  linkCount: number;
}

/**
 * The link RULES, and nothing else: the core's stateless `util linkIssue` / `linkRedeem` (code lifetime, how many pending codes, the order
 * `unknown → expired → conflict → alreadyLinked → limit → linked`). The host holds the code, its hash and the rows; it decides nothing the core
 * decides. Needs the loaded WASM, which the `CONVERSATION_CORE` dependency guarantees. Throws the core's refusal (`ConversationCoreError`) for a
 * malformed request (an out-of-range policy, an empty id): a programming or configuration error, never an outcome.
 */
@Injectable()
export class CoreLinkRules {
  constructor(@Inject(CONVERSATION_CORE) private readonly loaded: LoadedCore) {}

  issue(input: IssueInput): { link: PendingLink; dropped: string[] } {
    this.loaded.coreVersions();
    const answer = util({ fn: 'linkIssue', ...input });
    if (answer.fn !== 'linkIssue') throw new Error('unexpected core answer');
    return { link: answer.link, dropped: answer.dropped };
  }

  redeem(input: RedeemInput): { outcome: LinkOutcome; identity?: ChannelIdentity } {
    this.loaded.coreVersions();
    const answer = util({ fn: 'linkRedeem', ...input });
    if (answer.fn !== 'linkRedeem') throw new Error('unexpected core answer');
    return { outcome: answer.outcome, ...(answer.identity === undefined ? {} : { identity: answer.identity }) };
  }
}
