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
import type { Repository } from 'typeorm';
// One name, two meanings each: the class decorator (value) and the interface it promises (type).
import { AccountErasureParticipant, AccountPurgeParticipant, type AccountPurgeColumnRule } from '../../common/types/ExtensionPoints';
import { ConvCardHandleEntity } from '../entities/ConvCardHandleEntity';
import { ConvDeliveryEntity } from '../entities/ConvDeliveryEntity';

/**
 * How the account purge of `user` (physical deletion) treats this module's `user_id` columns: both are nullable (a delivery or a card may
 * belong to no account) and the rows are the account's own (where its cards were sent), so they are DELETED, never nulled.
 */
export const CONVERSATION_PURGE_COLUMN_RULES: readonly AccountPurgeColumnRule[] = [
  { table: 'conv_delivery', column: 'user_id', action: 'delete' },
  { table: 'conv_card_handle', column: 'user_id', action: 'delete' },
];

/**
 * The account erasure of `user` reaches this module without either importing the other: once an account is closed (and again when the deep
 * sweep reaches an account closed earlier), `onAccountErased` deletes the deliveries (their sent refs hold a channel's message ids) and the
 * card handles (keyed bindings) of the account. Idempotent. Also an account purge participant with column rules only. Without `user`,
 * nothing calls it. The tables of the later lots (links, channels, notices…) add their own deletions here.
 *
 * KNOWN GAP, BLOCKER for the lots C3 / C6 (README, « Bloquant »): the kit's own tables `vcc_conversation_snapshot` and `vcc_ticket` have no
 * `user_id`, so neither this erasure nor the retention purge reaches the snapshots of conversations with no ticket (message conversations) nor
 * the ticket bodies of an erased account. Harmless while no real message conversation exists (C1 stores none); to be solved before C3/C6 go live.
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
  ) {}

  async onAccountErased(userId: number): Promise<void> {
    await this.deliveries.delete({ userId });
    await this.handles.delete({ userId });
  }
}
