/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Column, Entity, PrimaryColumn } from 'typeorm';
import { epochMillis } from '../core/kits/nest/entities/columns';
import { integerFlag } from './ConvUserChannelEntity';

/**
 * A person's delivery preferences (`conv_user_pref`, one row per user): quiet hours (`HH:MM` to `HH:MM` in their time zone), the IANA time zone,
 * whether a `critical` info notice passes the quiet hours, the routing of each category to channels (JSON, null = every channel) and how a notice shows
 * while the app is open (`toast` or `browser`; null = the app's default). No row = the defaults (no quiet hours, UTC, critical passes, no routing). An
 * app's own fields (digest, previews…) stay in the app's table. Erased with the account. Portable types only (the two later columns are nullable: added
 * to an existing table without a migration).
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

  /** `{ security?, approval?, info? }` → channel kinds, JSON; null = no routing (every channel of the person). */
  @Column({ type: 'text', nullable: true })
  routing: string | null;

  /** `toast` or `browser` (a native notification while the app is open); null = the app's default (`toast`). */
  @Column({ name: 'inapp_display', type: 'varchar', length: 16, nullable: true })
  inappDisplay: string | null;

  @Column({ name: 'created_at', type: 'bigint', transformer: epochMillis })
  createdAt: number;

  @Column({ name: 'updated_at', type: 'bigint', transformer: epochMillis })
  updatedAt: number;
}
