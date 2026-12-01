/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import { LessThan, MoreThanOrEqual, type Repository } from 'typeorm';
import { isUniqueViolation } from '../../common/utils/dbErrors';
import { ConvMessageRefEntity } from '../entities/ConvMessageRefEntity';
import { ConversationKeyService } from '../host/ConversationKeyService';
import { TELEGRAM_DEFAULTS } from '../telegram/telegramConstants';

export interface MessageRefInput {
  channel: string;
  instance: string;
  /** The channel's own raw id of the message, as the press rule's `messageRawId` writes it (Telegram: `messageRawId(bot, chat, message)`). */
  rawMessageId: string;
  conversationId: string;
  /**
   * The app's OPAQUE id of what the message carried (a message id, a card id): at most 128 characters of `[A-Za-z0-9._:~-]` (`isOpaqueSubject`), so
   * free text and personal data cannot be stored here. Absent = none.
   */
  subject?: string;
  /** The account the message was sent to: REQUIRED, it is how the row is erased with the account (`forgetUser`, the account purge rule). */
  userId: number;
  at: number;
}

/** True for a subject of the right shape (see `MessageRefInput.subject`); `''` is no subject. */
export const isOpaqueSubject = (subject: unknown): subject is string => typeof subject === 'string' && /^[A-Za-z0-9._:~-]{0,128}$/.test(subject);

/** How old the latest message sent to a person may be for a reply that cannot name its message (Discord's `/vx reply`) to continue its conversation: 24 hours. */
export const LAST_SENT_WINDOW_MS = 24 * 3_600_000;

export interface MessageRefHit {
  conversationId: string;
  subject: string;
  userId: number | null;
}

/**
 * Which conversation a message sent on a channel belongs to (so a reply to it, `replyToRef`, finds its conversation: DC-7). Stored as a KEYED reference
 * (`ChannelRefHasher`), never the raw id; unique by `(channel, instance, ref)`, so recording twice is harmless (idempotent: the first record wins). Every row
 * names its account (`user_id`, so an erasure finds it) and is purged by age (`purgeExpired`, run by the daily maintenance: `ConversationLinkMaintenance`).
 */
@Injectable()
export class ConversationMessageRefs {
  constructor(
    @InjectRepository(ConvMessageRefEntity) private readonly rows: Repository<ConvMessageRefEntity>,
    private readonly keys: ConversationKeyService,
  ) {}

  /**
   * Inserts the reference unless `(channel, instance, ref)` is already there (the unique index decides); true when this call inserted it. Throws a
   * `RangeError` (fixed message) for a missing account or a subject that is not an opaque id: such a row could not be erased, or could hold personal data.
   */
  async record(input: MessageRefInput): Promise<boolean> {
    if (!Number.isSafeInteger(input.userId) || input.userId <= 0) throw new RangeError('MESSAGE_REF_USER_REQUIRED');
    if (input.subject !== undefined && !isOpaqueSubject(input.subject)) throw new RangeError('MESSAGE_REF_SUBJECT_NOT_OPAQUE');
    const ref = this.keys.refHasher().ref(input.channel, input.rawMessageId);
    // Already there (a card redrawn in place keeps its message): no insert at all, so no failed statement in the driver's log; a race still ends in the unique index.
    if ((await this.rows.count({ where: { channel: input.channel, instance: input.instance, ref } })) > 0) return false;
    try {
      await this.rows.insert({ id: randomUUID(), channel: input.channel, instance: input.instance, ref, conversationId: input.conversationId, subject: input.subject ?? '', userId: input.userId, createdAt: input.at });
      return true;
    } catch (error) {
      if (isUniqueViolation(error)) return false;
      throw error;
    }
  }

  /** The conversation a keyed message reference (an inbound `replyToRef`) belongs to, on that instance; undefined when unknown. */
  async lookup(channel: string, instance: string, ref: string): Promise<MessageRefHit | undefined> {
    const row = await this.rows.findOne({ where: { channel, instance, ref } });
    return row === null ? undefined : { conversationId: row.conversationId, subject: row.subject, userId: row.userId };
  }

  /**
   * The most recent reference recorded for `userId` on that instance (newest `created_at`, then id), undefined when none (lot C9.3): the conversation a
   * reply that cannot name its message (a Discord command) continues. Only references sent TO that person are ever read. With `within`, only a reference
   * recorded at most `maxAgeMs` before `now` counts (RB3 C9.3 M1: a reply never lands in a conversation the person last heard of long ago; the app passes
   * `LAST_SENT_WINDOW_MS`).
   */
  async latestFor(channel: string, instance: string, userId: number, within?: { now: number; maxAgeMs: number }): Promise<MessageRefHit | undefined> {
    if (!Number.isSafeInteger(userId) || userId <= 0) return undefined;
    const recent = within === undefined ? {} : { createdAt: MoreThanOrEqual(within.now - within.maxAgeMs) };
    const row = await this.rows.findOne({ where: { channel, instance, userId, ...recent }, order: { createdAt: 'DESC', id: 'DESC' } });
    return row === null ? undefined : { conversationId: row.conversationId, subject: row.subject, userId: row.userId };
  }

  /** Removes references older than `before` (host ms). */
  async purge(before: number): Promise<number> {
    return (await this.rows.delete({ createdAt: LessThan(before) })).affected ?? 0;
  }

  /** Removes the references sent more than `retentionMs` before `now` (the daily maintenance). */
  async purgeExpired(now: number, retentionMs: number = TELEGRAM_DEFAULTS.messageRefRetentionMs): Promise<number> {
    return this.purge(now - retentionMs);
  }

  async forgetUser(userId: number): Promise<void> {
    await this.rows.delete({ userId });
  }
}
