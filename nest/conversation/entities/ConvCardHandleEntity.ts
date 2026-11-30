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
 * `handle → card` of a signed button (`DeliveryRecord.handles`), with where the card was sent: the account, the discussion and the
 * messages, as KEYED references (`ChannelRefHasher`, never the raw ids). A press resolves its card only when it comes from there. One
 * card has one handle (derived from the card alone) and one row per recipient and discussion. A bot's chat id is personal data: only
 * keyed references are stored; the row is erased with the account (`user_id`).
 */
@Entity({ name: 'conv_card_handle' })
@Index('UQ_conv_card_handle_binding', ['handle', 'channel', 'instance', 'accountRef', 'chatRef'], { unique: true })
@Index('IDX_conv_card_handle_user', ['userId'])
@Index('IDX_conv_card_handle_expires', ['expiresAt'])
export class ConvCardHandleEntity {
  @PrimaryColumn({ type: 'varchar', length: 36 })
  id: string;

  /** The 12-character handle carried by the signed button. */
  @Column({ type: 'varchar', length: 16 })
  handle: string;

  @Column({ name: 'conversation_id', type: 'varchar', length: 256 })
  conversationId: string;

  /** `question` (a ticket) or `part` (a message). */
  @Column({ type: 'varchar', length: 12 })
  kind: string;

  /** The ticket id (`question`) or the message id (`part`). */
  @Column({ name: 'card_ref', type: 'varchar', length: 256 })
  cardRef: string;

  @Column({ name: 'part_index', type: 'integer', nullable: true })
  partIndex: number | null;

  @Column({ type: 'varchar', length: 32 })
  channel: string;

  @Column({ type: 'varchar', length: 64, default: '' })
  instance: string;

  @Column({ name: 'user_id', type: 'integer', nullable: true })
  userId: number | null;

  /** Keyed reference of the recipient's account on the channel. */
  @Column({ name: 'account_ref', type: 'varchar', length: 64 })
  accountRef: string;

  /** Keyed reference of the discussion the card was sent to. */
  @Column({ name: 'chat_ref', type: 'varchar', length: 64 })
  chatRef: string;

  /** JSON array of the keyed references of the messages the card was sent as (an edited card keeps its buttons: the list is replaced). */
  @Column({ name: 'message_refs', type: 'text' })
  messageRefs: string;

  /** Host ms after which the buttons no longer verify. */
  @Column({ name: 'expires_at', type: 'bigint', transformer: epochMillis })
  expiresAt: number;

  @Column({ name: 'created_at', type: 'bigint', transformer: epochMillis })
  createdAt: number;
}
