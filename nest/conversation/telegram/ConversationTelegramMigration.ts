/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import type { Repository } from 'typeorm';
import { isUniqueViolation } from '../../common/utils/dbErrors';
import { messageRawId } from '../core/connectors/telegram/cjs';
import { ConvChannelLinkEntity } from '../entities/ConvChannelLinkEntity';
import { ConversationKeyService } from '../host/ConversationKeyService';
import { ConversationMessageRefs, isOpaqueSubject } from '../links/ConversationMessageRefs';
import { CONVERSATION_LOG, type ConversationLog } from '../ports';
import { ConnectorStateStore, isSaneOffset } from './ConnectorStateStore';
import { TELEGRAM_CHANNEL, TELEGRAM_DEFAULTS } from './telegramConstants';
import { CONVERSATION_TELEGRAM_OPTIONS, type TelegramRuntimeOptions } from './telegramOptions';

/** Counts of one copy: `source = copied + present + skipped`, always (a run that cannot say so is a violation, never a silent loss). */
export interface MigrationCounts {
  source: number;
  /** Rows this run wrote. */
  copied: number;
  /** Rows already there (a rerun, or a row the new stack already made). */
  present: number;
  /** Rows deliberately not copied (see each method). */
  skipped: number;
  /** True when the three add up to `source`. */
  consistent: boolean;
}

/** One link row of the app's OLD stack (AgentHub `ac_telegram_link`), read by the app and handed over; the module knows no AgentHub table. */
export interface LegacyTelegramLink {
  userId: number;
  /** The bot's public id (the part of its token before `:`). */
  instance: string;
  /** The person's raw Telegram user id: hashed to the keyed reference here, never stored. */
  telegramUserId: string;
  /** The private chat id (where to write): in a private chat it IS the person's own id, a row where it differs is refused. */
  chatId: string;
  label?: string | null;
  /** How the old stack made it: only `code` (proved by the one-time code) is copied. */
  source: string;
  createdAt: number;
}

export interface LinkMigrationResult extends MigrationCounts {
  /** Of `skipped`: links that were not made by code (the person must link again: DP-1). */
  declined: number;
  /** Of `skipped`: the same Telegram account claimed by SEVERAL users, in this batch or already linked to another user: every claimant is refused (the runtime rule: both lose). */
  conflicts: number;
  /** Of `skipped`: links over `maxLinksPerBot` for their user and bot. */
  overLimit: number;
  /** Distinct users with at least one declined link: the app tells each, with the link to re-link (a `security` notice). In-process only, never traced. */
  declinedUsers: number[];
}

export interface LegacyTelegramOffset {
  instance: string;
  /** The old poller's `update_offset`: the next `getUpdates` offset (0 to 4 294 967 295). */
  offset: number;
  /** Host ms of the last update the old poller handled (`last_update_at`); null = unknown. An offset older than six days (or unknown) is NOT copied: Telegram has probably restarted its ids since. */
  lastUpdateAt: number | null;
}

export interface LegacyMessageRef {
  instance: string;
  chatId: string;
  messageId: string;
  conversationId: string;
  /** The app's opaque id (see `MessageRefInput.subject`); a row whose subject is not one is skipped. */
  subject?: string;
  /** The account the message went to: required (a row without one could never be erased), else skipped. */
  userId: number;
  /** Host ms when it was sent. */
  sentAt: number;
}

const DIGITS = /^[0-9]{1,20}$/;
const isUser = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

/** A link row of the right shape: a user, a bot id, and the private chat of the account (its chat id IS its own id). */
const wellFormed = (row: LegacyTelegramLink): boolean => isUser(row.userId) && DIGITS.test(row.instance) && DIGITS.test(row.telegramUserId) && row.chatId === row.telegramUserId;

/** True for a last-update time that is known, not in the future and within `staleMs` of `now`. */
const isFresh = (lastUpdateAt: number | null, now: number, staleMs: number): lastUpdateAt is number => lastUpdateAt !== null && Number.isSafeInteger(lastUpdateAt) && lastUpdateAt <= now && now - lastUpdateAt <= staleMs;

/** The users claiming each Telegram account in the batch (code links of a valid shape): an account with two is a conflict for all of them. */
function claimantsOf(rows: readonly LegacyTelegramLink[]): Map<string, Set<number>> {
  const claimed = new Map<string, Set<number>>();
  for (const row of rows) {
    if (row.source !== 'code' || !wellFormed(row)) continue;
    claimed.set(row.telegramUserId, (claimed.get(row.telegramUserId) ?? new Set<number>()).add(row.userId));
  }
  return claimed;
}

function counts(source: number, copied: number, present: number, skipped: number): MigrationCounts {
  return { source, copied, present, skipped, consistent: source === copied + present + skipped };
}

/**
 * The data-migration helpers of the Telegram lot (plan §5.2): idempotent copy functions the app calls with ITS OWN source rows, once per start until
 * its marker is set. Each takes the unique key of the target (a unique violation is « already present », not an error), counts
 * `source = copied + present + skipped`, never touches the source, and traces the counts only (`conversation.telegram.migration`: no id, no reference,
 * no address). A run whose counts do not add up is a `violation`: the caller must NOT set its marker.
 */
@Injectable()
export class ConversationTelegramMigration {
  constructor(
    @InjectRepository(ConvChannelLinkEntity) private readonly links: Repository<ConvChannelLinkEntity>,
    private readonly keys: ConversationKeyService,
    private readonly states: ConnectorStateStore,
    private readonly messageRefs: ConversationMessageRefs,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
    @Inject(CONVERSATION_TELEGRAM_OPTIONS) private readonly options: TelegramRuntimeOptions,
  ) {}

  /**
   * Links of kind `code` only (DP-1: a `declared` or `legacy` link proves nothing about who holds the account, so it is declined and the person links
   * again). Keyed by `(telegram, instance, keyed sender reference)`. The runtime rules hold: a Telegram account claimed by several users (in the batch, or
   * already linked to another) is a conflict for EVERY claimant, none is written; a user's links per bot never pass `maxLinksPerBot`.
   */
  async importLinks(rows: readonly LegacyTelegramLink[], now: number = Date.now()): Promise<LinkMigrationResult> {
    const claimed = claimantsOf(rows);
    const tally = { copied: 0, present: 0, skipped: 0, conflicts: 0, overLimit: 0, declined: 0 };
    const declinedUsers = new Set<number>();
    for (const row of rows) {
      if (row.source !== 'code') {
        tally.declined += 1;
        tally.skipped += 1;
        if (isUser(row.userId)) declinedUsers.add(row.userId);
        continue;
      }
      const verdict = (claimed.get(row.telegramUserId)?.size ?? 0) > 1 ? 'conflict' : await this.importLink(row, now);
      if (verdict === 'copied' || verdict === 'present') tally[verdict] += 1;
      else {
        tally.skipped += 1;
        if (verdict === 'conflict') tally.conflicts += 1;
        if (verdict === 'limit') tally.overLimit += 1;
      }
    }
    const result = { ...counts(rows.length, tally.copied, tally.present, tally.skipped), declined: tally.declined, conflicts: tally.conflicts, overLimit: tally.overLimit, declinedUsers: [...declinedUsers].sort((a, b) => a - b) };
    this.report('links', result, { declined: tally.declined, conflicts: tally.conflicts, overLimit: tally.overLimit });
    return result;
  }

  private async importLink(row: LegacyTelegramLink, now: number): Promise<'copied' | 'present' | 'invalid' | 'conflict' | 'limit'> {
    if (!wellFormed(row)) return 'invalid';
    const senderRef = this.keys.refHasher().ref(TELEGRAM_CHANNEL, row.telegramUserId);
    const known = await this.links.find({ where: { channel: TELEGRAM_CHANNEL, senderRef } });
    if (known.some((link) => link.userId !== row.userId)) return 'conflict';
    if (known.some((link) => link.instance === row.instance)) return 'present';
    if ((await this.links.count({ where: { userId: row.userId, channel: TELEGRAM_CHANNEL, instance: row.instance } })) >= this.options.maxLinks) return 'limit';
    try {
      await this.links.insert({
        id: randomUUID(),
        channel: TELEGRAM_CHANNEL,
        instance: row.instance,
        userId: row.userId,
        senderRef,
        address: row.chatId,
        label: row.label ?? null,
        source: 'code',
        createdAt: Number.isSafeInteger(row.createdAt) ? row.createdAt : now,
      });
      return 'copied';
    } catch (error) {
      if (isUniqueViolation(error)) return 'present';
      throw error;
    }
  }

  /**
   * The old poller's offsets, so the new fleet resumes where it stopped (run BEFORE the fleet starts). The stored offset only goes up: a rerun, or an offset
   * already past it, is `present`. Skipped: a malformed row, an offset beyond Telegram's 32-bit ids, and a STALE one (last update older than six days, or
   * unknown): after a week of silence Telegram restarts its ids at random, so that offset would silence the bot; the fleet starts without one instead.
   */
  async importOffsets(rows: readonly LegacyTelegramOffset[], now: number = Date.now()): Promise<MigrationCounts> {
    let copied = 0;
    let present = 0;
    let skipped = 0;
    for (const row of rows) {
      if (!DIGITS.test(row.instance) || !isSaneOffset(row.offset) || !isFresh(row.lastUpdateAt, now, this.options.offsetStaleMs)) skipped += 1;
      else if (await this.states.raiseOffset(TELEGRAM_CHANNEL, row.instance, row.offset, now, row.lastUpdateAt)) copied += 1;
      else present += 1;
    }
    const result = counts(rows.length, copied, present, skipped);
    this.report('offsets', result, {});
    return result;
  }

  /**
   * The references of the messages sent in the last 90 days (a reply to one of them finds its conversation: DC-7), recomputed as keyed references from
   * `messageRawId(instance, chat, message)`. Older or malformed rows are skipped. Keyed by `(telegram, instance, ref)`.
   */
  async importMessageRefs(rows: readonly LegacyMessageRef[], now: number = Date.now()): Promise<MigrationCounts> {
    let copied = 0;
    let present = 0;
    let skipped = 0;
    for (const row of rows) {
      if (!this.recentAndValid(row, now)) {
        skipped += 1;
        continue;
      }
      const inserted = await this.messageRefs.record({
        channel: TELEGRAM_CHANNEL,
        instance: row.instance,
        rawMessageId: messageRawId(row.instance, row.chatId, row.messageId),
        conversationId: row.conversationId,
        ...(row.subject === undefined ? {} : { subject: row.subject }),
        userId: row.userId,
        at: row.sentAt,
      });
      if (inserted) copied += 1;
      else present += 1;
    }
    const result = counts(rows.length, copied, present, skipped);
    this.report('refs', result, {});
    return result;
  }

  private recentAndValid(row: LegacyMessageRef, now: number): boolean {
    if (!DIGITS.test(row.instance) || !DIGITS.test(row.chatId) || !DIGITS.test(row.messageId)) return false;
    if (typeof row.conversationId !== 'string' || row.conversationId === '' || row.conversationId.length > 256) return false;
    if (!isUser(row.userId) || (row.subject !== undefined && !isOpaqueSubject(row.subject))) return false;
    if (!Number.isSafeInteger(row.sentAt) || row.sentAt > now) return false;
    return now - row.sentAt <= TELEGRAM_DEFAULTS.messageRefRetentionMs;
  }

  private report(kind: 'links' | 'offsets' | 'refs', result: MigrationCounts, extra: Record<string, number>): void {
    const { source, copied, present, skipped } = result;
    this.log.trace('conversation.telegram.migration', result.consistent ? 'ok' : 'violation', { kind, source, copied, present, skipped, ...extra });
  }
}
