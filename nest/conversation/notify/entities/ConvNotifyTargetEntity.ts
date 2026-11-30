/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Column, Entity, PrimaryColumn } from 'typeorm';
import { epochMillis } from '../../core/kits/nest/entities/columns';
import { integerFlag } from '../../entities/ConvUserChannelEntity';

/**
 * Where a person receives a channel that has an address of their own (`conv_notify_target`, key `(user_id, channel)`): a VERIFIED e-mail address, or a
 * webhook URL with the REFERENCE of its signing key (never the key: it is read from the app's secret store when a delivery is signed). `address` is
 * personal data. Erased with the account. Portable types only.
 */
@Entity({ name: 'conv_notify_target' })
export class ConvNotifyTargetEntity {
  @PrimaryColumn({ name: 'user_id', type: 'integer' })
  userId: number;

  @PrimaryColumn({ type: 'varchar', length: 32 })
  channel: string;

  @Column({ type: 'varchar', length: 2048 })
  address: string;

  /** The reference of the signing key in the app's secret store (webhook), or null. */
  @Column({ name: 'secret_ref', type: 'varchar', length: 128, nullable: true })
  secretRef: string | null;

  /** The address was verified (e-mail); a webhook is verified by its test delivery. */
  @Column({ type: 'integer', default: 0, transformer: integerFlag })
  verified: boolean;

  @Column({ name: 'created_at', type: 'bigint', transformer: epochMillis })
  createdAt: number;

  @Column({ name: 'updated_at', type: 'bigint', transformer: epochMillis })
  updatedAt: number;
}
