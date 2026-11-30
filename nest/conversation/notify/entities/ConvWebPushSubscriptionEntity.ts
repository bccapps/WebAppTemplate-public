/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Column, Entity, Index, PrimaryColumn } from 'typeorm';
import { epochMillis } from '../../core/kits/nest/entities/columns';

/**
 * A browser's Web Push subscription of a person (`conv_webpush_subscription`): the push service's `endpoint` (unique: one row per browser, personal
 * data), its two public keys (`p256dh`, `auth`: the secret shared with the browser). The VAPID key pair is NOT here (it is read by reference from the app's secret
 * store). Erased with the account. Portable types only.
 */
@Entity({ name: 'conv_webpush_subscription' })
@Index('UQ_conv_webpush_endpoint', ['endpoint'], { unique: true })
@Index('IDX_conv_webpush_user', ['userId'])
export class ConvWebPushSubscriptionEntity {
  @PrimaryColumn({ type: 'varchar', length: 36 })
  id: string;

  @Column({ name: 'user_id', type: 'integer' })
  userId: number;

  @Column({ type: 'varchar', length: 2048 })
  endpoint: string;

  @Column({ type: 'varchar', length: 128 })
  p256dh: string;

  @Column({ type: 'varchar', length: 64 })
  auth: string;

  @Column({ name: 'user_agent', type: 'varchar', length: 256, nullable: true })
  userAgent: string | null;

  @Column({ name: 'created_at', type: 'bigint', transformer: epochMillis })
  createdAt: number;

  @Column({ name: 'last_used_at', type: 'bigint', nullable: true, transformer: epochMillis })
  lastUsedAt: number | null;
}
