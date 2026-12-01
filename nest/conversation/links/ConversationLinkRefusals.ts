/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable } from '@nestjs/common';
import { traceChannel } from '../inbound/inboundConstants';
import { CONVERSATION_LOG, type ConversationLog } from '../ports';
import { ConversationLinkListeners, isLinkRefusalCode, type LinkRefusedEvent } from './linkListeners';

/** One notice per link per day: the refusal of a send is repeated by every message the person is sent, the notice is not. */
export const REFUSAL_NOTICE_WINDOW_MS = 24 * 3_600_000;
/** After a hook that failed, the link may be reported again from this long on (not at once: a hook that is down must not be hammered by a flood). */
export const REFUSAL_RETRY_MS = 15 * 60_000;
/** Links remembered at most (the oldest are forgotten first): a flood of refusals cannot grow the memory. */
export const REFUSAL_LINKS_MAX = 10_000;

/** What `report` did: `requested` (the host was asked), `deduped` (asked in the last day), `failed` (the host's hook threw), `ignored` (not a refusal of the link, or no host hook). */
export type RefusalReport = 'requested' | 'deduped' | 'failed' | 'ignored';

/**
 * The generic hook behind « tell the person her link was refused » (decision of 2026-12-01). A delivery that fails closed on the peer (`PEER_MISMATCH`,
 * `PEER_UNVERIFIED`, `ConversationChannelDeliveries`) reports the link here; the module asks the host's listeners (`ConversationLinkListener.onLinkRefused`) at most
 * ONCE PER LINK PER 24 HOURS, in memory — nothing is stored, nothing personal is kept: the key is the link's opaque id and the value a time. The host's hook never
 * breaks the delivery path: a throw is swallowed and traced by code (`conversation.channel.<channel>.peer`, `NOTICE_FAILED`), and the link may be reported again after
 * `REFUSAL_RETRY_MS`. With several processes each one reports once per day at most (the host's notice carries its own per-day key: AgentHub's does).
 * Traces carry codes only: never an address, a room, a number or an account id.
 */
@Injectable()
export class ConversationLinkRefusals {
  /** The clock (host ms); a spec replaces it. */
  clock: () => number = Date.now;
  /** Link id → host ms before which it is not reported again. */
  private readonly quietUntil = new Map<string, number>();

  constructor(
    private readonly listeners: ConversationLinkListeners,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
  ) {}

  /** Reports one refused delivery of a link. Never throws. */
  async report(event: LinkRefusedEvent): Promise<RefusalReport> {
    if (!isLinkRefusalCode(event.code) || !this.listeners.handles('onLinkRefused')) return 'ignored';
    const now = this.clock();
    if ((this.quietUntil.get(event.linkId) ?? 0) > now) return 'deduped';
    this.remember(event.linkId, now + REFUSAL_NOTICE_WINDOW_MS, now);
    try {
      const failed = await this.listeners.emit('onLinkRefused', event);
      if (failed === 0) {
        traceChannel(this.log, event.channel, 'peer', 'info', { code: 'NOTICE_REQUESTED', refusal: event.code });
        return 'requested';
      }
    } catch {
      // `emit` swallows a listener's failure itself; this is the net for anything else.
    }
    this.remember(event.linkId, now + REFUSAL_RETRY_MS, now);
    traceChannel(this.log, event.channel, 'peer', 'violation', { code: 'NOTICE_FAILED', refusal: event.code });
    return 'failed';
  }

  private remember(linkId: string, until: number, now: number): void {
    this.quietUntil.delete(linkId);
    if (this.quietUntil.size >= REFUSAL_LINKS_MAX) {
      for (const [key, at] of this.quietUntil) if (at <= now) this.quietUntil.delete(key);
      const oldest = this.quietUntil.keys().next();
      if (this.quietUntil.size >= REFUSAL_LINKS_MAX && oldest.done !== true) this.quietUntil.delete(oldest.value);
    }
    this.quietUntil.set(linkId, until);
  }
}
