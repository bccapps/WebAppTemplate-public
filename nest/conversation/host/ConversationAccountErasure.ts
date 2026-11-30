/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
// One name, two meanings each: the class decorator (value) and the interface it promises (type).
import { AccountErasureParticipant, AccountPurgeParticipant, type AccountPurgeColumnRule } from '../../common/types/ExtensionPoints';
import { ConvCardHandleEntity } from '../entities/ConvCardHandleEntity';
import { ConvDeliveryEntity } from '../entities/ConvDeliveryEntity';
import { ConvUserChannelEntity } from '../entities/ConvUserChannelEntity';
import { ConversationErasure } from './ConversationErasure';

/**
 * How the account purge of `user` (physical deletion) treats this module's `user_id` columns: all are the account's own rows (where its cards
 * were sent, which conversations it is in), so they are DELETED, never nulled. `conv_conversation_account` is also emptied BY the participant
 * (`purgeAccountRows`, which first deletes the snapshots and tickets it points to): the rule is the safety net, never the first deletion.
 */
export const CONVERSATION_PURGE_COLUMN_RULES: readonly AccountPurgeColumnRule[] = [
  { table: 'conv_delivery', column: 'user_id', action: 'delete' },
  { table: 'conv_card_handle', column: 'user_id', action: 'delete' },
  { table: 'conv_conversation_account', column: 'user_id', action: 'delete' },
  { table: 'conv_user_channel', column: 'user_id', action: 'delete' },
];

/**
 * The account erasure of `user` reaches this module without either importing the other: once an account is closed (and again when the deep
 * sweep reaches an account closed earlier), `onAccountErased` deletes the deliveries (their sent refs hold a channel's message ids), the card
 * handles (keyed bindings) AND the kit's conversations of the account: `vcc_conversation_snapshot` and `vcc_ticket` rows of every registered
 * conversation that involves only that account (`ConversationErasure`; a conversation shared with other accounts is kept for them, but the
 * person is revoked from its open tickets, the app's `participantErasure` hook runs, and only then does the link go). Idempotent. Also an account purge participant: `purgeAccountRows` does the same inside the purge transaction. Without `user`,
 * nothing calls it.
 */
@Injectable()
@AccountErasureParticipant()
@AccountPurgeParticipant()
export class ConversationAccountErasure implements AccountErasureParticipant, AccountPurgeParticipant {
  readonly erasureKey = 'conversation';
  readonly purgeKey = 'conversation';
  readonly purgeColumnRules = CONVERSATION_PURGE_COLUMN_RULES;

  constructor(
    @InjectRepository(ConvDeliveryEntity) private readonly deliveries: Repository<ConvDeliveryEntity>,
    @InjectRepository(ConvCardHandleEntity) private readonly handles: Repository<ConvCardHandleEntity>,
    private readonly erasure: ConversationErasure,
    // The person's channel switches (`conv_user_channel`, lot C3): the account's own rows.
    @InjectRepository(ConvUserChannelEntity) private readonly channels: Repository<ConvUserChannelEntity>,
  ) {}

  async onAccountErased(userId: number): Promise<void> {
    await this.deliveries.delete({ userId });
    await this.handles.delete({ userId });
    await this.channels.delete({ userId });
    await this.erasure.eraseAccount(userId);
  }

  /** The deep sweep (after `onAccountErased`): anything registered since (a conversation opened as the account closed) goes too. Counts only. */
  async sweepAccountData(userId: number): Promise<Record<string, number>> {
    const { conversations, tickets, links } = await this.erasure.eraseAccount(userId);
    return { conv_conversation: conversations, vcc_ticket: tickets, conv_conversation_account: links };
  }

  /** Inside the purge transaction, before the safety net: the account's conversations of the kit and its links (a rollback undoes them all). */
  async purgeAccountRows(userId: number, manager: EntityManager): Promise<Record<string, number>> {
    const { conversations, tickets, links } = await this.erasure.eraseAccount(userId, manager);
    return { conv_conversation: conversations, vcc_ticket: tickets, conv_conversation_account: links };
  }
}
