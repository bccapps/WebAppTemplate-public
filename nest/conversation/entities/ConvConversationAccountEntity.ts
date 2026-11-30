/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Column, Entity, Index, PrimaryColumn } from 'typeorm';
import { epochMillis } from '../core/kits/nest/entities/columns';

/**
 * The accounts a registered conversation involves (a recipient of its tickets, a participant of its messages): `(conversation_id, user_id)`.
 * The account erasure reads it BY `user_id` to find every `vcc_conversation_snapshot` and `vcc_ticket` row that involves the account; the
 * rows are the account's own, deleted with it (`user_id` rule of the purge). Additive: no existing table is touched.
 */
@Entity({ name: 'conv_conversation_account' })
@Index('IDX_conv_conversation_account_user', ['userId'])
export class ConvConversationAccountEntity {
  @PrimaryColumn({ name: 'conversation_id', type: 'varchar', length: 256 })
  conversationId: string;

  @PrimaryColumn({ name: 'user_id', type: 'integer' })
  userId: number;

  @Column({ name: 'created_at', type: 'bigint', transformer: epochMillis })
  createdAt: number;
}
