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
 * One notice in a person's in-app box (`inapp`, the browser channel of an app): written by `ConversationNotifier` for every active recipient,
 * whatever their quiet hours or external channels. `title` and `body` are the core's `Text` as JSON (`{ key, params? }` or `{ raw }`): the front
 * words them. `data` is the notice's flat map of non-sensitive ids. Personal data (the words may name a person): erased with the account (`user_id`) and
 * purged by age. `external_sent` counts the external deliveries made for this notice (the hourly caps are counted from it). Portable types only.
 */
@Entity({ name: 'conv_notice' })
@Index('IDX_conv_notice_user_created', ['userId', 'createdAt'])
@Index('UQ_conv_notice_user_dedup', ['userId', 'dedupKey'], { unique: true })
@Index('IDX_conv_notice_created', ['createdAt'])
export class ConvNoticeEntity {
  @PrimaryColumn({ type: 'varchar', length: 36 })
  id: string;

  @Column({ name: 'user_id', type: 'integer' })
  userId: number;

  @Column({ name: 'notice_type', type: 'varchar', length: 128 })
  noticeType: string;

  @Column({ type: 'varchar', length: 64 })
  source: string;

  @Column({ type: 'varchar', length: 16 })
  category: string;

  @Column({ type: 'varchar', length: 16 })
  priority: string;

  /** JSON of the core's `Text`. */
  @Column({ type: 'text' })
  title: string;

  /** JSON of the core's `Text`, or null. */
  @Column({ type: 'text', nullable: true })
  body: string | null;

  /** A RELATIVE path of the app, or null. */
  @Column({ type: 'varchar', length: 512, nullable: true })
  url: string | null;

  /** JSON of the flat `data` map, or null. */
  @Column({ type: 'text', nullable: true })
  data: string | null;

  /** At most one box entry per person for the same key; null = never deduplicated (a NULL never collides on either engine). */
  @Column({ name: 'dedup_key', type: 'varchar', length: 128, nullable: true })
  dedupKey: string | null;

  /** External deliveries made for this notice (`sent` only). */
  @Column({ name: 'external_sent', type: 'integer', default: 0 })
  externalSent: number;

  @Column({ name: 'created_at', type: 'bigint', transformer: epochMillis })
  createdAt: number;

  @Column({ name: 'read_at', type: 'bigint', nullable: true, transformer: epochMillis })
  readAt: number | null;
}
