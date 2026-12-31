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
import { IsNull, type Repository } from 'typeorm';
import { ConvConnectorStateEntity } from '../entities/ConvConnectorStateEntity';
import { MAX_UPDATE_OFFSET, TELEGRAM_DEFAULTS } from './telegramConstants';

/** What a poll cycle reports about the instance's health (a fixed failure word, never a message). */
export interface PollHealthReport {
  failures: number;
  lastCode: string | null;
}

/** True for an offset the store accepts from outside: a non-negative integer no larger than Telegram's 32-bit ids (`MAX_UPDATE_OFFSET`). */
export const isSaneOffset = (offset: unknown): offset is number => typeof offset === 'number' && Number.isSafeInteger(offset) && offset >= 0 && offset <= MAX_UPDATE_OFFSET;

/** True for a `/sync` token the store keeps: visible ASCII, no blank, 512 characters at most (a Matrix token is opaque, short, not secret). */
export const isSaneToken = (token: unknown): token is string => typeof token === 'string' && /^[\x21-\x7e]{1,512}$/.test(token);

const NEW_ROW = { pollOffset: null, pollToken: null, leaseOwner: null, leaseUntil: 0, failures: 0, lastCode: null, lastPolledAt: null, challengeAt: null };

/**
 * The shared polling state of the connector instances (`conv_connector_state`): the poll lease, the offset, the health. Every write is ONE
 * conditional statement (portable SQL on Postgres and SQLite, no advisory lock, no transaction held):
 *  - the lease is taken by `UPDATE … WHERE lease_owner = me OR lease_owner IS NULL OR lease_until <= now`: of two workers racing for a free or expired lease, the
 *    row's lock lets one UPDATE through and the other re-reads the new owner and matches nothing. The row is created (`INSERT … ON CONFLICT DO NOTHING`) only when
 *    there is none: the owner of a line takes its lease in one write, a worker that waits for it writes nothing;
 *  - renewing, advancing the offset and reporting health only match the row the caller owns (`lease_owner = me`): a worker that lost its lease writes nothing;
 *  - the offset only ever goes UP (`CASE WHEN poll_offset IS NULL OR poll_offset < :offset …`): a replay of an old batch never lowers it, EXCEPT
 *    when it is STALE: after a week without an update Telegram restarts its ids at a random number, so an offset whose `last_update_at` is older
 *    than `offsetStaleMs` (or null: a row of an older version) means nothing, is replaced by the next handled update and dropped by
 *    `clearStaleOffset` after an empty poll.
 * The lease is judged on each process's clock (`now` is passed in): keep clocks synchronised (NTP), as for the delivery lease.
 */
@Injectable()
export class ConnectorStateStore {
  constructor(@InjectRepository(ConvConnectorStateEntity) private readonly rows: Repository<ConvConnectorStateEntity>) {}

  /** Takes (or renews) the poll lease of `(channel, instance)` for `owner` until `now + ttlMs`; false while another live owner holds it. */
  async tryLease(channel: string, instance: string, owner: string, now: number, ttlMs: number): Promise<boolean> {
    if (await this.takeLease(channel, instance, owner, now, ttlMs)) return true;
    if ((await this.rows.count({ where: { channel, instance } })) > 0) return false;
    await this.rows
      .createQueryBuilder()
      .insert()
      .values({ channel, instance, ...NEW_ROW, lastUpdateAt: now, updatedAt: now })
      .orIgnore()
      .execute();
    return this.takeLease(channel, instance, owner, now, ttlMs);
  }

  private async takeLease(channel: string, instance: string, owner: string, now: number, ttlMs: number): Promise<boolean> {
    const taken = await this.rows
      .createQueryBuilder()
      .update()
      .set({ leaseOwner: owner, leaseUntil: now + ttlMs, updatedAt: now })
      .where('channel = :channel AND instance = :instance', { channel, instance })
      .andWhere('(lease_owner = :owner OR lease_owner IS NULL OR lease_until <= :now)', { owner, now })
      .execute();
    return (taken.affected ?? 0) === 1;
  }

  /** Extends the lease `owner` holds; false when it is not the owner any more (the lease ran out and another worker took it). */
  async renew(channel: string, instance: string, owner: string, now: number, ttlMs: number): Promise<boolean> {
    const done = await this.rows
      .createQueryBuilder()
      .update()
      .set({ leaseUntil: now + ttlMs, updatedAt: now })
      .where('channel = :channel AND instance = :instance AND lease_owner = :owner', { channel, instance, owner })
      .execute();
    return (done.affected ?? 0) === 1;
  }

  /**
   * Renews the lease AND raises the offset to at least `offset`, in one statement, only for the owner: false when the lease was lost (nothing
   * written). The offset never goes down, unless the stored one is stale (see the class): then `offset` replaces it. Records `now` as the last
   * update handled (an update the connector ignored counts too: Telegram's counter moved).
   */
  async advance(channel: string, instance: string, owner: string, offset: number, now: number, ttlMs: number, staleMs: number = TELEGRAM_DEFAULTS.offsetStaleMs): Promise<boolean> {
    const done = await this.rows
      .createQueryBuilder()
      .update()
      .set({
        leaseUntil: now + ttlMs,
        updatedAt: now,
        lastUpdateAt: now,
        pollOffset: () => 'CASE WHEN poll_offset IS NULL OR poll_offset < :offset OR last_update_at IS NULL OR last_update_at < :cutoff THEN :offset ELSE poll_offset END',
      })
      .where('channel = :channel AND instance = :instance AND lease_owner = :owner', { channel, instance, owner })
      .setParameters({ offset, cutoff: now - staleMs })
      .execute();
    return (done.affected ?? 0) === 1;
  }

  /**
   * Drops a STALE stored offset (no update handled for `staleMs`, or never recorded), only for the lease owner and only when there is one: after an
   * empty poll, once nothing is pending, the next `getUpdates` must carry none. True when a row changed. The caller resets its connector too.
   */
  async clearStaleOffset(channel: string, instance: string, owner: string, now: number, staleMs: number = TELEGRAM_DEFAULTS.offsetStaleMs): Promise<boolean> {
    const done = await this.rows
      .createQueryBuilder()
      .update()
      .set({ pollOffset: null, updatedAt: now })
      .where('channel = :channel AND instance = :instance AND lease_owner = :owner AND poll_offset IS NOT NULL', { channel, instance, owner })
      .andWhere('(last_update_at IS NULL OR last_update_at < :cutoff)', { cutoff: now - staleMs })
      .execute();
    return (done.affected ?? 0) === 1;
  }

  /** Writes the health of a finished cycle (owner only); a success clears the failure word. */
  async report(channel: string, instance: string, owner: string, health: PollHealthReport, now: number): Promise<void> {
    await this.rows.update(
      { channel, instance, leaseOwner: owner },
      { failures: health.failures, lastCode: health.lastCode, lastPolledAt: now, updatedAt: now },
    );
  }

  /** Frees the lease of `owner` (shutdown, bot removed): another worker takes it at once. */
  async release(channel: string, instance: string, owner: string): Promise<void> {
    await this.rows.update({ channel, instance, leaseOwner: owner }, { leaseOwner: null, leaseUntil: 0 });
  }

  /** The stored offset, stale or not, or null. */
  async offsetOf(channel: string, instance: string): Promise<number | null> {
    return (await this.rows.findOne({ where: { channel, instance } }))?.pollOffset ?? null;
  }

  /** The offset to resume from: null when none is stored OR the stored one is stale (see the class). */
  async resumeOffsetOf(channel: string, instance: string, now: number, staleMs: number = TELEGRAM_DEFAULTS.offsetStaleMs): Promise<number | null> {
    const row = await this.rows.findOne({ where: { channel, instance } });
    if (row === null || row.pollOffset === null) return null;
    return row.lastUpdateAt === null || row.lastUpdateAt < now - staleMs ? null : row.pollOffset;
  }

  /** The stored `/sync` token of a Matrix instance (lot C9.4), or null. */
  async tokenOf(channel: string, instance: string): Promise<string | null> {
    return (await this.rows.findOne({ where: { channel, instance } }))?.pollToken ?? null;
  }

  /**
   * Stores the `/sync` token of an instance (every batch before it was handled), only for the lease owner, renewing the lease in the same statement: false
   * when the lease was lost (nothing written) or the token is not storable (`isSaneToken`). Matrix tokens are opaque: unlike an offset they cannot be
   * compared, so the OWNER alone decides what comes next (a new owner resumes from what the last one stored).
   */
  async advanceToken(channel: string, instance: string, owner: string, token: string, now: number, ttlMs: number): Promise<boolean> {
    if (!isSaneToken(token)) return false;
    const done = await this.rows
      .createQueryBuilder()
      .update()
      .set({ pollToken: token, leaseUntil: now + ttlMs, updatedAt: now, lastUpdateAt: now })
      .where('channel = :channel AND instance = :instance AND lease_owner = :owner', { channel, instance, owner })
      .execute();
    return (done.affected ?? 0) === 1;
  }

  /** Drops the stored `/sync` token (the homeserver no longer knows it), only for the lease owner: the connector then primes from now. */
  async clearToken(channel: string, instance: string, owner: string, now: number): Promise<boolean> {
    const done = await this.rows.update({ channel, instance, leaseOwner: owner }, { pollToken: null, updatedAt: now });
    return (done.affected ?? 0) === 1;
  }

  /** The row of an instance (the health screen), or null. */
  async stateOf(channel: string, instance: string): Promise<ConvConnectorStateEntity | null> {
    return this.rows.findOne({ where: { channel, instance } });
  }

  /** The rows of every instance of a channel, in one read. */
  async statesOf(channel: string): Promise<ConvConnectorStateEntity[]> {
    return this.rows.find({ where: { channel } });
  }

  /**
   * Forgets an instance whose loop stopped: offset, lease and health. A Signal captcha challenge that is still pending SURVIVES it (the row is reset, not deleted): a
   * switch turned off and on, or a removed and re-added instance, must not lift the guard — only `clearChallenge` does.
   */
  async forget(channel: string, instance: string): Promise<void> {
    await this.rows.delete({ channel, instance, challengeAt: IsNull() });
    await this.rows.update({ channel, instance }, { pollOffset: null, pollToken: null, leaseOwner: null, leaseUntil: 0, failures: 0, lastCode: null, lastPolledAt: null });
  }

  /**
   * Signal: the captcha challenge of the account, as a boolean and the host ms it was raised (never a token). `pending: false` for an account with no row. The home is this
   * row (the per-instance operational state every process already shares); the flag is read at each connector build and, by the poll process, while a challenge is pending.
   */
  async challengeOf(channel: string, instance: string): Promise<{ pending: boolean; since: number | null }> {
    const since = (await this.rows.findOne({ where: { channel, instance } }))?.challengeAt ?? null;
    return { pending: since !== null, since };
  }

  /**
   * Raises the challenge of an account WITHOUT owning its lease (any process that sends may meet it): inserts the row when absent, then sets `challenge_at` only while it is
   * null (a second raise keeps the first time). True when this call raised it.
   */
  async raiseChallenge(channel: string, instance: string, now: number): Promise<boolean> {
    await this.rows
      .createQueryBuilder()
      .insert()
      .values({ channel, instance, ...NEW_ROW, lastUpdateAt: now, updatedAt: now })
      .orIgnore()
      .execute();
    const done = await this.rows
      .createQueryBuilder()
      .update()
      .set({ challengeAt: now, updatedAt: now })
      .where('channel = :channel AND instance = :instance AND challenge_at IS NULL', { channel, instance })
      .execute();
    return (done.affected ?? 0) === 1;
  }

  /**
   * Clears the challenge (the administrator's explicit action only): true when one was pending. With `since` it is a COMPARE-AND-SET on `challenge_at`: it clears only the
   * challenge that was read (a newer raise from another process, with another time, is left alone and the call answers false); without it, whatever is pending is cleared.
   */
  async clearChallenge(channel: string, instance: string, now: number, since?: number): Promise<boolean> {
    const query = this.rows
      .createQueryBuilder()
      .update()
      .set({ challengeAt: null, updatedAt: now })
      .where('channel = :channel AND instance = :instance AND challenge_at IS NOT NULL', { channel, instance });
    const done = await (since === undefined ? query : query.andWhere('challenge_at = :since', { since })).execute();
    return (done.affected ?? 0) === 1;
  }

  /**
   * Raises the offset of an instance WITHOUT owning its lease: only the data migration uses it, before any fleet runs (the offset of the
   * old poller, last updated at `lastUpdateAt`). Inserts the row when absent. Never lowers; an offset that is not sane (`isSaneOffset`) is
   * refused. Returns whether the stored offset changed.
   */
  async raiseOffset(channel: string, instance: string, offset: number, now: number, lastUpdateAt: number = now): Promise<boolean> {
    if (!isSaneOffset(offset)) return false;
    await this.rows
      .createQueryBuilder()
      .insert()
      .values({ channel, instance, ...NEW_ROW, lastUpdateAt, updatedAt: now })
      .orIgnore()
      .execute();
    const done = await this.rows
      .createQueryBuilder()
      .update()
      .set({ pollOffset: offset, lastUpdateAt, updatedAt: now })
      .where('channel = :channel AND instance = :instance', { channel, instance })
      .andWhere('(poll_offset IS NULL OR poll_offset < :offset)', { offset })
      .execute();
    return (done.affected ?? 0) === 1;
  }
}
