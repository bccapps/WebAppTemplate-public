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
import type { Repository } from 'typeorm';
import { isUniqueViolation } from '../../common/utils/dbErrors';
import { validateTargetUrl } from '../core/connectors/core/cjs';
import { CONVERSATION_LOG, type ConversationLog } from '../ports';
import { ConvNotifyTargetEntity } from '../entities/ConvNotifyTargetEntity';
import { ConversationNotifyError } from './notifyErrors';

/** The target of a person for `email` or `webhook`. `address` is personal data. */
export interface NotifyTarget {
  channel: 'email' | 'webhook';
  address: string;
  secretRef: string | null;
  verified: boolean;
}

/** A row of the app's previous store (`importRows`): an e-mail address is copied only when verified (the verification is redone otherwise). */
export interface NotifyTargetImport {
  userId: number;
  channel: string;
  address: string;
  secretRef?: string | null;
  verified: boolean;
}

/** Counts of an import: `source = copied + present + skipped` (`consistent`). */
export interface NotifyTargetImportCounts {
  source: number;
  copied: number;
  present: number;
  skipped: number;
  consistent: boolean;
}

const EMAIL = /^[^\s@<>()[\]\\,;:"]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
const REF = /^[A-Za-z0-9_.:-]{1,128}$/;
const validUser = (userId: unknown): userId is number => typeof userId === 'number' && Number.isSafeInteger(userId) && userId > 0;

/** A normalised e-mail address (trimmed, lower-cased), or null. */
export function normalizeEmailAddress(value: unknown): string | null {
  const text = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return text.length > 0 && text.length <= 320 && EMAIL.test(text) ? text : null;
}

/**
 * Where a person receives the channels that have an address of their own (`conv_notify_target`, key `(user_id, channel)`): a verified e-mail address and a
 * webhook URL with the REFERENCE of its signing key (the key is read from the app's secret store when a delivery is signed; it is never stored here).
 * A webhook URL is judged by the connector's rule (`validateTargetUrl`: https, no credentials, no fragment; an administrator may use `http`); the
 * address itself (private ranges, rebinding) is judged again by the connector's network guard at every send. The module has no route that writes here: the
 * app's own verification flow calls these methods.
 */
@Injectable()
export class ConversationNotifyTargets {
  constructor(
    @InjectRepository(ConvNotifyTargetEntity) private readonly rows: Repository<ConvNotifyTargetEntity>,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
  ) {}

  async get(userId: number, channel: 'email' | 'webhook'): Promise<NotifyTarget | null> {
    if (!validUser(userId)) return null;
    const row = await this.rows.findOne({ where: { userId, channel } });
    return row === null ? null : { channel, address: row.address, secretRef: row.secretRef, verified: row.verified === true };
  }

  /** Sets the person's VERIFIED e-mail address (the app verified it). */
  async setEmail(userId: number, address: unknown, now = Date.now()): Promise<void> {
    const email = normalizeEmailAddress(address);
    if (!validUser(userId) || email === null) throw new ConversationNotifyError('INVALID_INPUT', 'address');
    await this.upsert(userId, 'email', email, null, true, now);
  }

  /** Sets the person's webhook: its URL (checked) and the reference of its signing key. `admin` allows `http` and private targets (the `admin` connector instance). */
  async setWebhook(userId: number, url: unknown, secretRef: unknown, options: { admin: boolean; verified?: boolean }, now = Date.now()): Promise<void> {
    const verdict = validateTargetUrl(url, { admin: options.admin });
    if (!validUser(userId) || !verdict.ok || typeof secretRef !== 'string' || !REF.test(secretRef)) throw new ConversationNotifyError('INVALID_INPUT', 'url');
    await this.upsert(userId, 'webhook', verdict.url.toString(), secretRef, options.verified === true, now);
  }

  async remove(userId: number, channel: 'email' | 'webhook'): Promise<boolean> {
    if (!validUser(userId)) return false;
    return ((await this.rows.delete({ userId, channel })).affected ?? 0) > 0;
  }

  /**
   * Copies the targets of the app's previous store: insert or ignore on `(user_id, channel)` (a row already here is never overwritten). An e-mail address that
   * was not verified is skipped; a webhook keeps its secret REFERENCE (never the key). Never touches the source.
   */
  async importRows(rows: readonly NotifyTargetImport[], now = Date.now()): Promise<NotifyTargetImportCounts> {
    const counts = { source: rows.length, copied: 0, present: 0, skipped: 0 };
    for (const row of rows) {
      const ready = this.importable(row);
      if (ready === null) {
        counts.skipped += 1;
        continue;
      }
      if (await this.insertImported(ready, now)) counts.copied += 1;
      else counts.present += 1;
    }
    const consistent = counts.source === counts.copied + counts.present + counts.skipped;
    this.log.trace('conversation.notify.migration', consistent ? 'ok' : 'violation', { what: 'targets', ...counts });
    return { ...counts, consistent };
  }

  async forgetUser(userId: number): Promise<number> {
    if (!validUser(userId)) return 0;
    return (await this.rows.delete({ userId })).affected ?? 0;
  }

  private importable(row: NotifyTargetImport): (NotifyTargetImport & { channel: 'email' | 'webhook'; address: string }) | null {
    if (!validUser(row.userId)) return null;
    if (row.channel === 'email') {
      const email = normalizeEmailAddress(row.address);
      return email !== null && row.verified === true ? { ...row, channel: 'email', address: email, secretRef: null } : null;
    }
    if (row.channel !== 'webhook' || typeof row.address !== 'string' || row.address.length > 2048 || row.address.trim() === '') return null;
    if (row.secretRef !== undefined && row.secretRef !== null && (typeof row.secretRef !== 'string' || !REF.test(row.secretRef))) return null;
    return { ...row, channel: 'webhook', address: row.address.trim() };
  }

  private async insertImported(row: NotifyTargetImport & { channel: 'email' | 'webhook' }, now: number): Promise<boolean> {
    if ((await this.rows.count({ where: { userId: row.userId, channel: row.channel } })) > 0) return false;
    try {
      await this.rows.insert({ userId: row.userId, channel: row.channel, address: row.address, secretRef: row.secretRef ?? null, verified: row.verified === true, createdAt: now, updatedAt: now });
      return true;
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      return false;
    }
  }

  private async upsert(userId: number, channel: 'email' | 'webhook', address: string, secretRef: string | null, verified: boolean, now: number): Promise<void> {
    await this.rows.createQueryBuilder().insert().into(ConvNotifyTargetEntity).values({ userId, channel, address, secretRef, verified, createdAt: now, updatedAt: now }).orIgnore().execute();
    await this.rows.createQueryBuilder().update(ConvNotifyTargetEntity).set({ address, secretRef, verified, updatedAt: now }).where('user_id = :userId AND channel = :channel', { userId, channel }).execute();
  }
}
