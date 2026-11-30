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
 * A one-time link code: 32 random bytes shown ONCE to the user, only their SHA-256 is stored (`code_hash`). Bound to the connector instance it
 * was made for (a code works on that bot only), single use (`used_at` set by a conditional UPDATE), short lived (`expires_at`). The row is
 * the `PendingLink` the core's `linkRedeem` reasons on (`id` = its `linkId`).
 */
@Entity({ name: 'conv_link_code' })
@Index('UQ_conv_link_code_hash', ['codeHash'], { unique: true })
@Index('IDX_conv_link_code_user', ['userId', 'channel', 'instance'])
@Index('IDX_conv_link_code_expires', ['expiresAt'])
export class ConvLinkCodeEntity {
  @PrimaryColumn({ type: 'varchar', length: 36 })
  id: string;

  @Column({ type: 'varchar', length: 32 })
  channel: string;

  @Column({ type: 'varchar', length: 64 })
  instance: string;

  @Column({ name: 'user_id', type: 'integer' })
  userId: number;

  /** Hex SHA-256 of the code. */
  @Column({ name: 'code_hash', type: 'varchar', length: 64 })
  codeHash: string;

  @Column({ name: 'created_at', type: 'bigint', transformer: epochMillis })
  createdAt: number;

  @Column({ name: 'expires_at', type: 'bigint', transformer: epochMillis })
  expiresAt: number;

  /** Set once, by a conditional UPDATE: the code is consumed whatever the outcome. */
  @Column({ name: 'used_at', type: 'bigint', nullable: true, transformer: epochMillis })
  usedAt: number | null;

  /** The `LinkOutcome` of the use (`linked`, `conflict`…), null while unused. */
  @Column({ type: 'varchar', length: 16, nullable: true })
  outcome: string | null;
}
