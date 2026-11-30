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
 * The module's index of the conversations of the kit: one row per conversation an app REGISTERED (`ConversationRegistry`), by the same key as
 * `vcc_conversation_snapshot` / `vcc_ticket` (`conversation_id`). The kit's two tables carry no account and no retention date: this row (and
 * `conv_conversation_account`) is how the erasure of an account finds its snapshots and ticket bodies, and `retain_until` is the retention date
 * of a conversation with no ticket. Holds no content, no participant id, no address: only the key the host chose (a correlation id, never a
 * personal identifier).
 */
@Entity({ name: 'conv_conversation' })
@Index('IDX_conv_conversation_retain', ['retainUntil'])
export class ConvConversationEntity {
  @PrimaryColumn({ name: 'conversation_id', type: 'varchar', length: 256 })
  conversationId: string;

  /**
   * Host ms after which an IDLE conversation with no ticket is purged, whatever its last activity (the app's hard date). Null = the idle rule
   * (`conversation_conversationRetentionDays` after the snapshot's last save).
   */
  @Column({ name: 'retain_until', type: 'bigint', nullable: true, transformer: epochMillis })
  retainUntil: number | null;

  @Column({ name: 'created_at', type: 'bigint', transformer: epochMillis })
  createdAt: number;
}
