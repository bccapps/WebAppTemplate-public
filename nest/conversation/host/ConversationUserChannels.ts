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
import { In, type Repository } from 'typeorm';
import { isUniqueViolation } from '../../common/utils/dbErrors';
import { ConvUserChannelEntity } from '../entities/ConvUserChannelEntity';
import { CONVERSATION_LOG, type ConversationLog } from '../ports';

/** A channel name of `conv_user_channel`: lowercase, 32 characters at most. */
export const USER_CHANNEL_PATTERN = /^[a-z][a-z0-9_-]{0,31}$/;

export type ConversationUserChannelErrorCode = 'INVALID_INPUT' | 'ADMIN_DISABLED';

export class ConversationUserChannelError extends Error {
  constructor(readonly code: ConversationUserChannelErrorCode) {
    super(code);
    this.name = 'ConversationUserChannelError';
  }
}

/** A person's switch for one channel. */
export interface UserChannelState {
  channel: string;
  enabled: boolean;
  adminDisabled: boolean;
  position: number;
}

/** A row the app copies from its previous store (`importRows`). */
export interface UserChannelImport {
  userId: number;
  channel: string;
  enabled: boolean;
  adminDisabled: boolean;
  position?: number;
}

/**
 * Counts of an import: `source = copied + present + skipped` (`consistent`). `adminApplied` (a part of `present`): rows already set here that
 * the source's administrator switch-off was applied to.
 */
export interface UserChannelImportCounts {
  source: number;
  copied: number;
  present: number;
  skipped: number;
  adminApplied: number;
  consistent: boolean;
}

function validUser(userId: unknown): userId is number {
  return typeof userId === 'number' && Number.isSafeInteger(userId) && userId > 0;
}

function validChannel(channel: unknown): channel is string {
  return typeof channel === 'string' && USER_CHANNEL_PATTERN.test(channel);
}

/**
 * The per-person channel switches (`conv_user_channel`): whether a person wants the app to reach them on a channel, and whether an
 * administrator turned it off. The module decides nothing with them: the app reads `enabledFor` before it delivers. Writes are conditional
 * (insert or ignore, then one UPDATE), the same SQL on Postgres and SQLite.
 */
@Injectable()
export class ConversationUserChannels {
  constructor(
    @InjectRepository(ConvUserChannelEntity) private readonly rows: Repository<ConvUserChannelEntity>,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
  ) {}

  /** The person's switch, `null` when they never set it (the app's default applies). */
  async get(userId: number, channel: string): Promise<UserChannelState | null> {
    if (!validUser(userId) || !validChannel(channel)) throw new ConversationUserChannelError('INVALID_INPUT');
    const row = await this.rows.findOne({ where: { userId, channel } });
    return row === null ? null : { channel, enabled: row.enabled === true, adminDisabled: row.adminDisabled === true, position: row.position };
  }

  /**
   * The accounts among `userIds` the app may reach on `channel`: a row on and not disabled by an administrator, or no row when
   * `defaultEnabled`. An administrator's switch-off always wins.
   */
  async enabledFor(userIds: readonly number[], channel: string, options: { defaultEnabled: boolean }): Promise<Set<number>> {
    if (!validChannel(channel)) throw new ConversationUserChannelError('INVALID_INPUT');
    const wanted = [...new Set(userIds.filter(validUser))];
    if (wanted.length === 0) return new Set();
    const rows = await this.rows.find({ where: { channel, userId: In(wanted) } });
    const byUser = new Map(rows.map((row) => [row.userId, row]));
    return new Set(
      wanted.filter((userId) => {
        const row = byUser.get(userId);
        return row === undefined ? options.defaultEnabled : row.enabled === true && row.adminDisabled !== true;
      }),
    );
  }

  /** The person turns the channel on or off. Turning on a channel an administrator turned off is refused (`ADMIN_DISABLED`), nothing written. */
  async setEnabled(userId: number, channel: string, enabled: boolean, now = Date.now()): Promise<UserChannelState> {
    if (!validUser(userId) || !validChannel(channel) || typeof enabled !== 'boolean') throw new ConversationUserChannelError('INVALID_INPUT');
    await this.rows.createQueryBuilder().insert().into(ConvUserChannelEntity).values({ userId, channel, enabled: false, adminDisabled: false, position: 0, createdAt: now, updatedAt: now }).orIgnore().execute();
    const update = this.rows.createQueryBuilder().update(ConvUserChannelEntity).set({ enabled, updatedAt: now }).where('user_id = :userId AND channel = :channel', { userId, channel });
    // One statement: an administrator's switch-off landing between a read and a write can never be undone by the person.
    if (enabled) update.andWhere('admin_disabled = :off', { off: 0 });
    const { affected } = await update.execute();
    if (enabled && affected !== 1) {
      this.log.trace('conversation.user-channel', 'info', { channel, code: 'ADMIN_DISABLED' });
      throw new ConversationUserChannelError('ADMIN_DISABLED');
    }
    this.log.trace('conversation.user-channel', 'ok', { channel, enabled });
    return (await this.get(userId, channel)) as UserChannelState;
  }

  /**
   * An administrator turns a person's channel off (`disabled: true`: the person cannot turn it back on, `setEnabled` refuses) or lifts that switch-off (`false`). Only the
   * administrator's flag is written: the person's own switch (`enabled`) stays as they set it (lifting does not turn a channel the person turned off back on). A row is
   * created (off) when the person never chose. One conditional statement each, the same SQL on Postgres and SQLite.
   */
  async setAdminDisabled(userId: number, channel: string, disabled: boolean, now = Date.now()): Promise<UserChannelState> {
    if (!validUser(userId) || !validChannel(channel) || typeof disabled !== 'boolean') throw new ConversationUserChannelError('INVALID_INPUT');
    await this.rows.createQueryBuilder().insert().into(ConvUserChannelEntity).values({ userId, channel, enabled: false, adminDisabled: false, position: 0, createdAt: now, updatedAt: now }).orIgnore().execute();
    await this.rows.createQueryBuilder().update(ConvUserChannelEntity).set({ adminDisabled: disabled, updatedAt: now }).where('user_id = :userId AND channel = :channel', { userId, channel }).execute();
    this.log.trace('conversation.user-channel', 'ok', { channel, adminDisabled: disabled });
    return (await this.get(userId, channel)) as UserChannelState;
  }

  /**
   * Every person's switch of `channels` (an administrators' list: metadata only), oldest first in a stable order, one page: `limit` rows at most (1 to 5000,
   * default 1000) after `offset` (the caller reads the next page until a short one); `userId`: one person's only.
   */
  async listAll(channels: readonly string[], options: { limit?: number; offset?: number; userId?: number } = {}): Promise<Array<UserChannelState & { userId: number; createdAt: number; updatedAt: number }>> {
    const wanted = channels.filter(validChannel);
    if (wanted.length === 0 || (options.userId !== undefined && !validUser(options.userId))) return [];
    const { limit = 1000, offset = 0 } = options;
    const take = Number.isSafeInteger(limit) && limit > 0 && limit <= 5000 ? limit : 1000;
    const skip = Number.isSafeInteger(offset) && offset > 0 ? offset : 0;
    const where = { channel: In(wanted), ...(options.userId === undefined ? {} : { userId: options.userId }) };
    const rows = await this.rows.find({ where, order: { createdAt: 'ASC', userId: 'ASC', channel: 'ASC' }, take, skip });
    return rows.map((row) => ({ userId: row.userId, channel: row.channel, enabled: row.enabled === true, adminDisabled: row.adminDisabled === true, position: row.position, createdAt: Number(row.createdAt), updatedAt: Number(row.updatedAt) }));
  }

  /**
   * Copies the switches of the app's previous store (a migration): insert or ignore, so a switch the person already set here is never
   * overwritten — except an administrator's switch-off of the source, which always wins: applied to the row already here (`admin_disabled`
   * on, `enabled` off; one conditional statement). Never touches the source. Returns the counts (`consistent` false = do not mark the
   * migration done).
   */
  async importRows(rows: readonly UserChannelImport[], now = Date.now()): Promise<UserChannelImportCounts> {
    const counts = { source: rows.length, copied: 0, present: 0, skipped: 0, adminApplied: 0 };
    for (const row of rows) {
      if (!validUser(row.userId) || !validChannel(row.channel) || typeof row.enabled !== 'boolean' || typeof row.adminDisabled !== 'boolean') {
        counts.skipped += 1;
        continue;
      }
      if (await this.importOne(row, now)) {
        counts.copied += 1;
        continue;
      }
      counts.present += 1;
      if (row.adminDisabled && (await this.applyAdminSwitchOff(row.userId, row.channel, now))) counts.adminApplied += 1;
    }
    const consistent = counts.source === counts.copied + counts.present + counts.skipped;
    this.log.trace('conversation.user-channel.import', consistent ? 'ok' : 'violation', { ...counts });
    return { ...counts, consistent };
  }

  /** Inserts the imported row; `false` when the person's row is already here. */
  private async importOne(row: UserChannelImport, now: number): Promise<boolean> {
    if ((await this.rows.count({ where: { userId: row.userId, channel: row.channel } })) > 0) return false;
    const position = Number.isSafeInteger(row.position) ? (row.position as number) : 0;
    try {
      await this.rows.insert({ userId: row.userId, channel: row.channel, enabled: row.enabled, adminDisabled: row.adminDisabled, position, createdAt: now, updatedAt: now });
      return true;
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      return false;
    }
  }

  /** An administrator's switch-off on a row already here (`true` when it changed it). */
  private async applyAdminSwitchOff(userId: number, channel: string, now: number): Promise<boolean> {
    const { affected } = await this.rows
      .createQueryBuilder()
      .update(ConvUserChannelEntity)
      .set({ adminDisabled: true, enabled: false, updatedAt: now })
      .where('user_id = :userId AND channel = :channel', { userId, channel })
      .andWhere('admin_disabled = :off', { off: 0 })
      .execute();
    return (affected ?? 0) > 0;
  }

  /** The account's switches (erasure). */
  async forgetUser(userId: number): Promise<number> {
    if (!validUser(userId)) return 0;
    return (await this.rows.delete({ userId })).affected ?? 0;
  }
}
