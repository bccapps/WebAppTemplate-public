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
 * A person's delivery preferences (`conv_user_pref`, one row per user): quiet hours (`HH:MM` to `HH:MM` in their time zone), the IANA time zone, and
 * whether a `critical` info notice passes the quiet hours. No row = the defaults (no quiet hours, UTC, critical passes). An app's own fields
 * (digest, previews…) stay in the app's table. Erased with the account. Portable types only.
 */
@Entity({ name: 'conv_user_pref' })
export class ConvUserPrefEntity {
  @PrimaryColumn({ name: 'user_id', type: 'integer' })
  userId: number;

  @Column({ name: 'quiet_start', type: 'varchar', length: 5, nullable: true })
  quietStart: string | null;

  @Column({ name: 'quiet_end', type: 'varchar', length: 5, nullable: true })
  quietEnd: string | null;

  @Column({ type: 'varchar', length: 64, default: 'UTC' })
  timezone: string;

  @Column({ name: 'critical_bypass', type: 'integer', default: 1, transformer: integerFlag })
  criticalBypass: boolean;

  @Column({ name: 'created_at', type: 'bigint', transformer: epochMillis })
  createdAt: number;

  @Column({ name: 'updated_at', type: 'bigint', transformer: epochMillis })
  updatedAt: number;
}
