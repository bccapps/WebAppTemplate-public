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
 * « This message of the channel was sent for that conversation »: the lookup a reply needs (`replyToRef` of an inbound update → the conversation
 * and subject it answers, DC-7). The message is a KEYED reference (`refOf(messageRawId(instance, chat, message))`), never a raw id; `subject` is an
 * opaque id of the app (a message id, a card id: no content, no personal data: `ConversationMessageRefs.record` checks its shape). Unique by
 * `(channel, instance, ref)`; purged by age (`ConversationLinkMaintenance`); erased with the account (`user_id`, always set by `record`).
 */
@Entity({ name: 'conv_message_ref' })
@Index('UQ_conv_message_ref', ['channel', 'instance', 'ref'], { unique: true })
@Index('IDX_conv_message_ref_user', ['userId'])
@Index('IDX_conv_message_ref_created', ['createdAt'])
export class ConvMessageRefEntity {
  @PrimaryColumn({ type: 'varchar', length: 36 })
  id: string;

  @Column({ type: 'varchar', length: 32 })
  channel: string;

  @Column({ type: 'varchar', length: 64 })
  instance: string;

  /** Keyed reference of the message on the channel. */
  @Column({ type: 'varchar', length: 64 })
  ref: string;

  @Column({ name: 'conversation_id', type: 'varchar', length: 256 })
  conversationId: string;

  /** The app's opaque id of what the message carried (a message, a card); '' when none. */
  @Column({ type: 'varchar', length: 256, default: '' })
  subject: string;

  /** The account the message was sent to; `record` always sets it (the column stays nullable: no change of an existing table). */
  @Column({ name: 'user_id', type: 'integer', nullable: true })
  userId: number | null;

  /** Host ms when the message was sent. */
  @Column({ name: 'created_at', type: 'bigint', transformer: epochMillis })
  createdAt: number;
}
