/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable } from '@nestjs/common';
import type { ConversationRuntimeOptions } from '../conversationOptions';
import { ConversationConnectors } from '../host/ConversationConnectors';
import { CONVERSATION_OPTIONS, type ResolvedDelivery } from '../ports';
import { TELEGRAM_CHANNEL } from '../telegram/telegramConstants';
import { ConversationLinkService } from './ConversationLinkService';

/** Where a user is reached on Telegram: the bot, the private chat. The chat id is personal data: it goes into `ResolvedDelivery`, never a trace. */
export interface TelegramAddress {
  userId: number;
  instance: string;
  /** The private chat id: where `execute` writes to. */
  address: string;
  linkId: string;
}

/** What the app's `ConversationTargetResolver` adds to an address to make a delivery. */
export type DeliveryBase = Pick<ResolvedDelivery, 'conversationId' | 'cards' | 'buttonsExpireAt'>;

/**
 * The link tables as an address book for the target resolver. A user is reached through a link whose bot is REGISTERED in this process (a revoked or
 * unconfigured bot is skipped, never written to): the bot the conversation lives on (`preferredInstance`) when the user is linked there, else her
 * oldest link. For a private chat the chat id IS the account's own Telegram id, so `account` (what a press must come from) is the address.
 */
@Injectable()
export class ConversationTelegramTargets {
  constructor(
    private readonly links: ConversationLinkService,
    private readonly connectors: ConversationConnectors,
    @Inject(CONVERSATION_OPTIONS) private readonly runtime: Pick<ConversationRuntimeOptions, 'participants'>,
  ) {}

  async addressOf(userId: number, preferredInstance?: string): Promise<TelegramAddress | undefined> {
    const live = new Set(this.connectors.registry.instances(TELEGRAM_CHANNEL));
    const reachable = (await this.links.linksOf(userId, TELEGRAM_CHANNEL)).filter((link) => live.has(link.instance));
    const chosen = reachable.find((link) => link.instance === preferredInstance) ?? reachable[0];
    return chosen === undefined ? undefined : { userId, instance: chosen.instance, address: chosen.address, linkId: chosen.id };
  }

  /** The same for a participant id of the module's `participants` rule (`DeliverRequest.recipient`); undefined for any other shape. */
  async addressOfParticipant(participantId: string, preferredInstance?: string): Promise<TelegramAddress | undefined> {
    const userId = this.runtime.participants.userOf(participantId);
    return userId === null ? undefined : this.addressOf(userId, preferredInstance);
  }

  /** The delivery for an address: the registry sends through `instance`; the press must come from `account` in `address`'s chat. */
  deliveryOf(address: TelegramAddress, base: DeliveryBase): ResolvedDelivery {
    return { ...base, target: { address: address.address }, instance: address.instance, userId: address.userId, account: address.address };
  }
}
