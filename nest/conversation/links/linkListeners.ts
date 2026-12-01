/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Injectable } from '@nestjs/common';
import type { LinkOutcome } from '../core/types';

/** A `/start <code>` that was used. `address` and `lang` are for the answer the app writes back; nothing here is ever traced. */
export interface LinkAttemptEvent {
  channel: string;
  instance: string;
  outcome: LinkOutcome;
  /** The user the code belonged to; absent when no code matched (`unknown`). */
  userId?: number;
  /** Where the sender wrote from (a private chat id): reply there. Personal data. */
  address: string;
  /** The sender's language tag, when the channel said it. */
  lang?: string;
  /**
   * True when the module's reply budget for strangers is spent (a `/start <code>` that opened nothing, too many from this bot, this sender or this chat):
   * the attempt was consumed, the app must NOT answer it. A listener that still wants to do its own work (a notice to the user's OTHER channels) may.
   */
  throttled: boolean;
}

/** A link removed by its owner. */
export interface LinkRemovedEvent {
  channel: string;
  instance: string;
  userId: number;
}

/** Why a delivery to a person was refused for her link's sake: another account is in her room (`PEER_MISMATCH`), or her link cannot vouch for the peer any more (`PEER_UNVERIFIED`). */
export const LINK_REFUSAL_CODES = ['PEER_MISMATCH', 'PEER_UNVERIFIED'] as const;
export type LinkRefusalCode = (typeof LINK_REFUSAL_CODES)[number];

export const isLinkRefusalCode = (value: unknown): value is LinkRefusalCode => (LINK_REFUSAL_CODES as readonly unknown[]).includes(value);

/**
 * A delivery to a person was refused because the peer no longer matches her link (decision of 2026-12-01). Opaque ids and a code, NOTHING else: never her address, her
 * room, her number or her account id on the channel — the app must not need them (the notice it writes names the channel kind only). The module calls
 * `onLinkRefused` at most once per link per 24 hours (`ConversationLinkRefusals`), so a flood of refused sends never floods her.
 */
export interface LinkRefusedEvent {
  /** The app's user the link belongs to. */
  userId: number;
  /** The channel kind (`matrix`, `whatsapp`, `signal`). */
  channel: string;
  /** The link's own opaque id (`conv_channel_link.id`). */
  linkId: string;
  code: LinkRefusalCode;
}

/**
 * What the app (and the notifier of a later lot) plugs in to react to links: answer the person who sent the code in her language, and tell
 * her OTHER channels that a new account was linked (a `security` notice: a link grants the right to answer from that account). The module writes
 * no text itself. A listener that throws is ignored (a link is never undone by a failed notice).
 */
export interface ConversationLinkListener {
  onLinkAttempt?(event: LinkAttemptEvent): Promise<void> | void;
  onUnlinked?(event: LinkRemovedEvent): Promise<void> | void;
  /**
   * A delivery was refused because the peer no longer matches the link (`LinkRefusedEvent`): tell the person on her OTHER channels or in the app — never through
   * the refused link —, with the channel kind and the instruction to re-link or remove the link, no identifier. Optional; a throw is swallowed and traced by code.
   */
  onLinkRefused?(event: LinkRefusedEvent): Promise<void> | void;
}

@Injectable()
export class ConversationLinkListeners {
  private readonly listeners: ConversationLinkListener[] = [];

  /** Adds a listener; returns the function that removes it. */
  register(listener: ConversationLinkListener): () => void {
    this.listeners.push(listener);
    return () => {
      const at = this.listeners.indexOf(listener);
      if (at >= 0) this.listeners.splice(at, 1);
    };
  }

  /** Whether any listener handles `name` (a host that does not, is not asked: nothing is remembered). */
  handles(name: keyof ConversationLinkListener): boolean {
    return this.listeners.some((listener) => typeof listener[name] === 'function');
  }

  /** Tells every listener, in order; a failure of one is swallowed (the count of failures is returned for the caller's trace). */
  async emit<K extends keyof ConversationLinkListener>(name: K, event: Parameters<NonNullable<ConversationLinkListener[K]>>[0]): Promise<number> {
    let failed = 0;
    for (const listener of [...this.listeners]) {
      const handler = listener[name] as ((event: unknown) => Promise<void> | void) | undefined;
      if (handler === undefined) continue;
      try {
        await handler.call(listener, event);
      } catch {
        failed += 1;
      }
    }
    return failed;
  }
}
