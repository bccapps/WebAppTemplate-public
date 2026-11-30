/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import { IsNull, LessThan, type Repository } from 'typeorm';
import type { Notice, Scalar, Text } from '../core/types';
import { EventStreamService } from '../../common/event-stream/EventStreamService';
import { CONVERSATION_LOG, type ConversationLog } from '../ports';
import { ConvNoticeEntity } from '../entities/ConvNoticeEntity';
import { HOUR_MS } from './notifyConstants';
import { ConversationNotifyError } from './notifyErrors';
import type { ConversationNoticeDto, ConversationNoticeListDto } from './notifyDtos';
import { CONVERSATION_NOTIFY_OPTIONS, type ResolvedNotifyOptions } from './notifyOptions';

/** The live topic (`EventStreamService`, user audience) the front's notice list listens to: `{ type: 'notice.created' | 'notice.read', id }`. */
export const CONVERSATION_NOTICES_TOPIC = 'conversation.notices';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LIST_MAX = 100;
const validUser = (userId: unknown): userId is number => typeof userId === 'number' && Number.isSafeInteger(userId) && userId > 0;

/** The hourly counts the notifier feeds the core's caps with (external deliveries `sent`, from `external_sent` of the person's last hour of notices). */
export interface ExternalCounts {
  /** The person's deliveries of the same group (approvals; info and security). */
  group: number;
  /** Every delivery of the person, whatever the category. */
  all: number;
  /** Every delivery of the whole app. */
  app: number;
}

function parseJson<T>(text: string | null): T | null {
  if (text === null) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

function dtoOf(row: ConvNoticeEntity): ConversationNoticeDto {
  return {
    id: row.id,
    noticeType: row.noticeType,
    source: row.source,
    category: row.category as ConversationNoticeDto['category'],
    priority: row.priority as ConversationNoticeDto['priority'],
    title: parseJson<Text>(row.title) ?? { raw: '' },
    body: parseJson<Text>(row.body),
    url: row.url,
    data: parseJson<Record<string, Scalar>>(row.data),
    createdAt: row.createdAt,
    read: row.readAt !== null,
  };
}

/**
 * The in-app box (`conv_notice`, the `inapp` channel): one entry per person and notice, written by the notifier whatever the quiet hours or external channels
 * (a box is not an interruption), at most one per `(person, dedupKey)`. Reads and acknowledgements are scoped to the caller: another person's entry is the same
 * `NOT_FOUND` as an unknown one. The newest `maxNoticesPerUser` entries are kept (never one of the last hour: the caps count it); older ones are purged by age (`purge`) and with the account (`forgetUser`).
 */
@Injectable()
export class ConversationNoticeInbox {
  constructor(
    @InjectRepository(ConvNoticeEntity) private readonly rows: Repository<ConvNoticeEntity>,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
    @Inject(CONVERSATION_NOTIFY_OPTIONS) private readonly options: ResolvedNotifyOptions,
    @Optional() private readonly events?: EventStreamService,
  ) {}

  /** Writes the entry; `stored: false` (and the id of the earlier entry) when the person already has one for the notice's `dedupKey`. */
  async store(userId: number, notice: Notice, now = Date.now()): Promise<{ id: string; stored: boolean }> {
    if (!validUser(userId)) throw new ConversationNotifyError('INVALID_INPUT');
    const id = randomUUID();
    const dedupKey = notice.dedupKey ?? null;
    const row: Partial<ConvNoticeEntity> = {
      id,
      userId,
      noticeType: notice.noticeType,
      source: notice.source,
      category: notice.category,
      priority: notice.priority ?? 'normal',
      title: JSON.stringify(notice.title),
      body: notice.body === undefined ? null : JSON.stringify(notice.body),
      url: notice.url ?? null,
      data: notice.data === undefined ? null : JSON.stringify(notice.data),
      dedupKey,
      externalSent: 0,
      createdAt: now,
      readAt: null,
    };
    await this.rows.createQueryBuilder().insert().into(ConvNoticeEntity).values(row).orIgnore().execute();
    const mine = await this.rows.findOne({ where: { id } });
    if (mine !== null) {
      await this.prune(userId, now);
      this.publish(userId, { type: 'notice.created', id });
      return { id, stored: true };
    }
    const earlier = await this.rows.findOne({ where: { userId, dedupKey: dedupKey as string } });
    return { id: earlier?.id ?? id, stored: false };
  }

  /** The person's box, newest first (at most 100), optionally the unread ones only. */
  async list(userId: number, options: { unreadOnly?: boolean; limit?: number } = {}): Promise<ConversationNoticeListDto> {
    if (!validUser(userId)) throw new ConversationNotifyError('INVALID_INPUT');
    const limit = Number.isInteger(options.limit) && (options.limit as number) > 0 ? Math.min(options.limit as number, LIST_MAX) : LIST_MAX;
    const found = await this.rows.find({ where: { userId, ...(options.unreadOnly === true ? { readAt: IsNull() } : {}) }, order: { createdAt: 'DESC', id: 'DESC' }, take: limit });
    return { notices: found.map(dtoOf), unread: await this.unread(userId) };
  }

  async unread(userId: number): Promise<number> {
    return this.rows.count({ where: { userId, readAt: IsNull() } });
  }

  /** The person reads (acknowledges) one entry. An id that is not a UUID, unknown or another person's is `NOT_FOUND`. Reading again changes nothing. */
  async markRead(userId: number, id: unknown, now = Date.now()): Promise<ConversationNoticeDto> {
    if (!validUser(userId) || typeof id !== 'string' || !UUID.test(id)) throw new ConversationNotifyError('NOT_FOUND');
    const key = id.toLowerCase();
    const row = await this.rows.findOne({ where: { id: key, userId } });
    if (row === null) throw new ConversationNotifyError('NOT_FOUND');
    if (row.readAt === null) {
      await this.rows.createQueryBuilder().update(ConvNoticeEntity).set({ readAt: now }).where('id = :id AND user_id = :userId AND read_at IS NULL', { id: key, userId }).execute();
      this.log.trace('conversation.notify.inbox', 'ok', { action: 'read', category: row.category });
      this.publish(userId, { type: 'notice.read', id: key });
    }
    return dtoOf((await this.rows.findOneOrFail({ where: { id: key, userId } })));
  }

  /** One more external delivery made for the entry (`sent` only): the hourly caps count these. */
  async recordExternalSent(id: string): Promise<void> {
    await this.rows.createQueryBuilder().update(ConvNoticeEntity).set({ externalSent: () => 'external_sent + 1' }).where('id = :id', { id }).execute();
  }

  /** The external deliveries of the last hour: the person's (same group, and all) and the app's. `groupCategories` = the categories of the notice being decided's group. */
  async externalCounts(userId: number, groupCategories: readonly string[], sinceMs: number): Promise<ExternalCounts> {
    const sum = async (where: string, params: Record<string, unknown>): Promise<number> => {
      const raw = await this.rows.createQueryBuilder('n').select('COALESCE(SUM(n.external_sent), 0)', 'total').where('n.created_at >= :since', { since: sinceMs }).andWhere(where, params).getRawOne<{ total: string | number }>();
      return Number(raw?.total ?? 0);
    };
    return {
      group: await sum('n.user_id = :userId AND n.category IN (:...categories)', { userId, categories: groupCategories }),
      all: await sum('n.user_id = :userId', { userId }),
      app: await sum('1 = 1', {}),
    };
  }

  /** Entries created before `cutoffMs`. */
  async purge(cutoffMs: number): Promise<number> {
    return (await this.rows.delete({ createdAt: LessThan(cutoffMs) })).affected ?? 0;
  }

  /** The account's entries (erasure). */
  async forgetUser(userId: number): Promise<number> {
    if (!validUser(userId)) return 0;
    return (await this.rows.delete({ userId })).affected ?? 0;
  }

  /** Tells the person's open tabs (`conversation.notices`, user audience: the id only, never the words); a stream that fails never fails the write. */
  private publish(userId: number, event: { type: 'notice.created' | 'notice.read'; id: string }): void {
    try {
      this.events?.publish(CONVERSATION_NOTICES_TOPIC, event, { userId });
    } catch {
      // The box is written; the tab reads it at its next visit.
    }
  }

  /**
   * Keeps the newest `maxNoticesPerUser` entries of the person, but never removes one created in the last hour: the hourly caps COUNT those rows (`external_sent`, see
   * `externalCounts`), so pruning them would let a burst of notices erase its own count and slip past the caps. A box over its bound for an hour shrinks at the next store after it.
   */
  private async prune(userId: number, now: number): Promise<void> {
    const max = this.options.maxNoticesPerUser;
    const surplus = await this.rows.find({ where: { userId }, select: { id: true, createdAt: true }, order: { createdAt: 'DESC', id: 'DESC' }, skip: max, take: 100 });
    const prunable = surplus.filter((row) => row.createdAt < now - HOUR_MS);
    if (prunable.length > 0) await this.rows.delete(prunable.map((row) => row.id));
  }
}
