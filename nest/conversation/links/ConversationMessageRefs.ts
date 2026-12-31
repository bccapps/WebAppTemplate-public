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
import { Between, In, LessThan, type Repository } from 'typeorm';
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

export interface MessageRefHit {
  conversationId: string;
  subject: string;
  userId: number | null;
}

/** What a person read on a channel instance: the keyed references of messages; `upTo`: and everything sent to them there before. */
export interface ReadByInput {
  channel: string;
  instance: string;
  userId: number;
  refs: readonly string[];
  upTo: boolean;
}

/** How far back an « up to » receipt reaches, and how many messages it covers. */
const READ_BACK_MS = 7 * 86_400_000;
const READ_BACK_ROWS = 200;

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
   * What reading these messages means: per conversation, the subjects of those sent to THIS person through that instance, the newest first. A reference the hub never sent, or
   * sent to someone else, is nothing; a message recorded without a subject says nothing by itself.
   */
  async readBy({ channel, instance, userId, refs, upTo }: ReadByInput): Promise<Array<{ conversationId: string; subjects: string[] }>> {
    if (refs.length === 0) return [];
    const order = { createdAt: 'DESC' } as const;
    const named = await this.rows.find({ where: { channel, instance, userId, ref: In([...refs]) }, order });
    const newest = named[0]?.createdAt;
    const rows = upTo && newest !== undefined
      ? await this.rows.find({ where: { channel, instance, userId, createdAt: Between(newest - READ_BACK_MS, newest) }, order, take: READ_BACK_ROWS })
      : named;
    const read = new Map<string, Set<string>>();
    for (const { conversationId, subject } of rows) if (subject !== '') read.set(conversationId, (read.get(conversationId) ?? new Set()).add(subject));
    return [...read].map(([conversationId, subjects]) => ({ conversationId, subjects: [...subjects] }));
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
