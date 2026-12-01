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

/** How a link was made. Only `code` (the person proved to hold the account by sending the one-time code) is ever created or imported. */
export type ConvChannelLinkSource = 'code';

/**
 * A person's account on a channel, linked to a user of the app, through ONE connector instance (the Telegram bot the code was made with).
 * The sender is identified by its KEYED reference (`sender_ref`, `ChannelRefHasher`), never a raw id. `address` is where to write to the
 * person (a Telegram private chat id): the one clear personal datum, needed to send and not derivable from a keyed hash; it is erased with the
 * link and with the account (`user_id`), and shown to nobody. `label` (`@handle`) only feeds the linking screen.
 */
@Entity({ name: 'conv_channel_link' })
@Index('UQ_conv_channel_link_sender', ['channel', 'instance', 'senderRef'], { unique: true })
@Index('IDX_conv_channel_link_user', ['userId', 'channel'])
@Index('IDX_conv_channel_link_ref', ['channel', 'senderRef'])
export class ConvChannelLinkEntity {
  @PrimaryColumn({ type: 'varchar', length: 36 })
  id: string;

  @Column({ type: 'varchar', length: 32 })
  channel: string;

  /** The connector instance (the bot's public id) the link was made through. */
  @Column({ type: 'varchar', length: 64 })
  instance: string;

  @Column({ name: 'user_id', type: 'integer' })
  userId: number;

  /** Keyed reference of the person's id on the channel (`r1:…`). */
  @Column({ name: 'sender_ref', type: 'varchar', length: 64 })
  senderRef: string;

  /** Where to write to the person (Telegram: the private chat id). Personal data. 254 characters (an e-mail address, a Matrix room id), widened from 64 on 2026-12-01 (pure widening). */
  @Column({ type: 'varchar', length: 254 })
  address: string;

  /**
   * `@handle`, for the linking screen only; a Matrix link also keeps the person's Matrix user id here (255 characters at most by the spec): the CANDIDATE the delivery
   * checks against `sender_ref` (`ConversationChannelDeliveries.verifiedPeerOf`). 320 characters (an e-mail label), widened from 64 on 2026-12-01 (pure widening). Personal data, never traced.
   */
  @Column({ type: 'varchar', length: 320, nullable: true })
  label: string | null;

  @Column({ type: 'varchar', length: 12 })
  source: ConvChannelLinkSource;

  @Column({ name: 'created_at', type: 'bigint', transformer: epochMillis })
  createdAt: number;

  /**
   * WhatsApp only (lot C9.5): host ms of the person's last message to the business number — the start of her 24-hour customer-service window. Written by one
   * conditional statement that only moves it forward (`ConversationLinkService.touchInbound`); null = unknown (a link of another channel, or no message since
   * the column was added): a delivery that needs it is then refused. Nullable, added.
   */
  @Column({ name: 'last_inbound_at', type: 'bigint', nullable: true, transformer: epochMillis })
  lastInboundAt: number | null;
}
