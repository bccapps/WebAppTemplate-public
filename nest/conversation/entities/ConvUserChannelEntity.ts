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

/** A flag stored as an integer (0 / 1): the module's tables use portable types only (`integer`, `varchar`, `text`, `bigint`). */
export const integerFlag = {
  to: (value: boolean | null | undefined): number => (value === true ? 1 : 0),
  from: (value: unknown): boolean => value === 1 || value === true || value === '1',
};

/**
 * A person's switch for one delivery channel of the app (`messaging`, later `telegram`, `email`…): `(user_id, channel)`. No address, no secret:
 * only whether the person wants the channel and whether an administrator turned it off. Read by the app when it delivers; the rows are the
 * account's own, deleted with it (`user_id` rule of the purge). Additive: no existing table is touched.
 */
@Entity({ name: 'conv_user_channel' })
export class ConvUserChannelEntity {
  @PrimaryColumn({ name: 'user_id', type: 'integer' })
  userId: number;

  @PrimaryColumn({ type: 'varchar', length: 32 })
  channel: string;

  /** The person's own switch. */
  @Column({ type: 'integer', default: 0, transformer: integerFlag })
  enabled: boolean;

  /** Turned off by an administrator: the person cannot turn it on again (only an administrator lifts it). */
  @Column({ name: 'admin_disabled', type: 'integer', default: 0, transformer: integerFlag })
  adminDisabled: boolean;

  /** The order the person gave the channel (lower first); 0 when unset. */
  @Column({ type: 'integer', default: 0 })
  position: number;

  @Column({ name: 'created_at', type: 'bigint', transformer: epochMillis })
  createdAt: number;

  @Column({ name: 'updated_at', type: 'bigint', transformer: epochMillis })
  updatedAt: number;
}
