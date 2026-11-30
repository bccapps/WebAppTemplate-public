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
import { TelegramFleet } from '../telegram/TelegramFleet';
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
 * unconfigured bot is skipped, never written to) AND is the operator's or the user's OWN bot: a link on another owner's personal bot is never used (a
 * bot id that changed hands — an operator's bot replaced, then registered by a user as their own — must not carry other users' messages through that
 * user's bot). The bot the conversation lives on (`preferredInstance`) when the user is reachable there, else her oldest such link. For a private
 * chat the chat id IS the account's own Telegram id, so `account` (what a press must come from) is the address.
 */
@Injectable()
export class ConversationTelegramTargets {
  constructor(
    private readonly links: ConversationLinkService,
    private readonly connectors: ConversationConnectors,
    private readonly fleet: TelegramFleet,
    @Inject(CONVERSATION_OPTIONS) private readonly runtime: Pick<ConversationRuntimeOptions, 'participants'>,
  ) {}

  /** Every address of a user, oldest link first: a bot registered here, the operator's or her own. */
  async addressesOf(userId: number): Promise<TelegramAddress[]> {
    const live = new Set(this.connectors.registry.instances(TELEGRAM_CHANNEL));
    return (await this.links.linksOf(userId, TELEGRAM_CHANNEL))
      .filter((link) => live.has(link.instance) && this.mayCarry(link.instance, userId))
      .map((link) => ({ userId, instance: link.instance, address: link.address, linkId: link.id }));
  }

  async addressOf(userId: number, preferredInstance?: string): Promise<TelegramAddress | undefined> {
    const reachable = await this.addressesOf(userId);
    return reachable.find((address) => address.instance === preferredInstance) ?? reachable[0];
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

  /** A bot carries a user's messages when it is the operator's (owner null) or her own; a bot this process does not run carries nothing. */
  private mayCarry(instance: string, userId: number): boolean {
    const spec = this.fleet.specOf(instance);
    return spec !== undefined && (spec.ownerUserId === null || spec.ownerUserId === userId);
  }
}
