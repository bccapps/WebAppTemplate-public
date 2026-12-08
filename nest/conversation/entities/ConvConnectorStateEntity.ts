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

/**
 * The polling state of ONE connector instance (a Telegram bot, a Matrix account), shared by every worker: the offset (where `getUpdates` resumes) or, for
 * Matrix, the opaque `/sync` token (`poll_token`, lot C9.4), the lease that makes one worker poll an instance at a time, and the health last seen. The key is `(channel, instance)`. `poll_offset` rather than `offset`: `OFFSET`
 * is a reserved word of SQL. No secret, no token, no personal data: the instance is the bot's PUBLIC id, `last_code` a fixed failure word.
 */
@Entity({ name: 'conv_connector_state' })
export class ConvConnectorStateEntity {
  @PrimaryColumn({ type: 'varchar', length: 32 })
  channel: string;

  @PrimaryColumn({ type: 'varchar', length: 64 })
  instance: string;

  /** Every update below it is processed (the next `getUpdates` offset); null = nothing processed yet. */
  @Column({ name: 'poll_offset', type: 'bigint', nullable: true, transformer: epochMillis })
  pollOffset: number | null;

  /**
   * Matrix (lot C9.4): the `/sync` token every batch before it was handled by (the connector's `since`: opaque, NOT a secret, 512 visible characters at most);
   * null = none stored (the connector then primes from now, no history). Telegram rows leave it null. Added nullable: `sync` adds it without loss.
   */
  @Column({ name: 'poll_token', type: 'varchar', length: 512, nullable: true })
  pollToken: string | null;

  /** Token of the worker that polls this instance now; null = nobody. */
  @Column({ name: 'lease_owner', type: 'varchar', length: 36, nullable: true })
  leaseOwner: string | null;

  /** Host ms until which the lease holds; 0 = free. */
  @Column({ name: 'lease_until', type: 'bigint', default: 0, transformer: epochMillis })
  leaseUntil: number;

  /** Consecutive failed polls of the owner (0 = healthy). */
  @Column({ type: 'integer', default: 0 })
  failures: number;

  /** The last failure word (`TOKEN_INVALID`, `RATE_LIMITED`…), null when healthy. */
  @Column({ name: 'last_code', type: 'varchar', length: 48, nullable: true })
  lastCode: string | null;

  @Column({ name: 'last_polled_at', type: 'bigint', nullable: true, transformer: epochMillis })
  lastPolledAt: number | null;

  /**
   * Host ms when the worker last HANDLED an update of this bot (set with the offset, the row's creation for a new row). After a week without
   * one Telegram picks the next `update_id` at random, so an offset older than that is meaningless (`ConnectorStateStore`): null on a row of
   * an older version = treated as stale.
   */
  @Column({ name: 'last_update_at', type: 'bigint', nullable: true, transformer: epochMillis })
  lastUpdateAt: number | null;

  /**
   * Signal (lot C9.6, EXPERIMENTAL): host ms when a captcha challenge (`PROOF_REQUIRED`) was raised for the account and not yet cleared by an administrator; null = none
   * pending. A boolean with its time, NEVER the challenge token. Written by whoever raises it (any process that sends) and by the administrator's action; the reset of a row
   * that nobody polls any more (`ConnectorStateStore.forget`) keeps it. Added nullable: `sync` adds it without loss; every other channel leaves it null.
   */
  @Column({ name: 'challenge_at', type: 'bigint', nullable: true, transformer: epochMillis })
  challengeAt: number | null;

  @Column({ name: 'updated_at', type: 'bigint', transformer: epochMillis })
  updatedAt: number;
}
