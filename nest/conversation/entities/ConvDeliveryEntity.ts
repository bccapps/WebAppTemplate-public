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

/** The states of a delivery row: `reserved` (a worker holds the send) then `delivered` (the connector reported `sent`). */
export type ConvDeliveryState = 'reserved' | 'delivered';

/**
 * One delivery of the core to one recipient on one channel, WITHOUT content: the unique index `(channel, instance, recipient,
 * delivery_key)` is the reservation made before `execute` (two workers sending the same key send one message), `sent_refs` the channel's
 * own ids of what was sent (kept only after `sent`, for an `edit` and for the `duplicate` answer). Instants are epoch milliseconds
 * (portable, like the kit's tables). `sent_refs` can hold a chat or message id: personal data, erased with the account (`user_id`).
 */
@Entity({ name: 'conv_delivery' })
@Index('UQ_conv_delivery_key', ['channel', 'instance', 'recipient', 'deliveryKey'], { unique: true })
@Index('IDX_conv_delivery_user', ['userId'])
@Index('IDX_conv_delivery_updated', ['updatedAt'])
export class ConvDeliveryEntity {
  @PrimaryColumn({ type: 'varchar', length: 36 })
  id: string;

  @Column({ type: 'varchar', length: 32 })
  channel: string;

  /** The connector instance (a bot, a mailbox); '' when the channel has one. */
  @Column({ type: 'varchar', length: 64, default: '' })
  instance: string;

  /** Participant id of the recipient (opaque, the core's). */
  @Column({ type: 'varchar', length: 256 })
  recipient: string;

  /** `DeliverRequest.key` (`t:<ticketId>`…). */
  @Column({ name: 'delivery_key', type: 'varchar', length: 256 })
  deliveryKey: string;

  @Column({ type: 'varchar', length: 12 })
  state: ConvDeliveryState;

  /** Token of the worker that holds the reservation: only that worker completes or releases it. */
  @Column({ type: 'varchar', length: 36 })
  owner: string;

  /** End of the reservation: a worker that died after reserving is replaced after this instant. */
  @Column({ name: 'reserved_until', type: 'bigint', transformer: epochMillis })
  reservedUntil: number;

  @Column({ name: 'user_id', type: 'integer', nullable: true })
  userId: number | null;

  /** JSON array of the channel's own ids of the messages sent. */
  @Column({ name: 'sent_refs', type: 'text' })
  sentRefs: string;

  @Column({ name: 'created_at', type: 'bigint', transformer: epochMillis })
  createdAt: number;

  @Column({ name: 'updated_at', type: 'bigint', transformer: epochMillis })
  updatedAt: number;
}
