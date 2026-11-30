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
import type { Repository } from 'typeorm';
import { isUniqueViolation } from '../../common/utils/dbErrors';
import type { DeliveryPrefs, DeliveryRouting } from '../core/types';
import { ConvUserPrefEntity } from '../entities/ConvUserPrefEntity';
import { CONVERSATION_LOG, CONVERSATION_PREFS, type ConversationLog, type ConversationPrefs } from '../ports';
import { HHMM, isTimeZone } from './notifyConstants';
import { ConversationNotifyError } from './notifyErrors';
import { DEFAULT_INAPP_DISPLAY, inappDisplayOfColumn, isInappDisplay, parseRouting, routingColumnOf, routingOfColumn, type InappDisplay } from './prefsFields';

/** What a person has chosen (defaults when no row): quiet hours (both bounds or none), time zone, whether a `critical` info notice passes them. */
export interface UserPrefsState {
  quietHours: { start: string; end: string } | null;
  timezone: string;
  criticalBypass: boolean;
  /** Each category to the channel kinds it may use (null = every channel of the person). */
  routing: DeliveryRouting | null;
  /** How a notice shows while the app is open (`toast` by default). */
  inappDisplay: InappDisplay;
  /** When the person last saved (null = never: the defaults). */
  updatedAt: number | null;
}

/** What `update` accepts: only the fields present change; `quietHours: null` clears the window. */
export interface UserPrefsPatch {
  quietHours?: { start: string; end: string } | null;
  timezone?: string;
  criticalBypass?: boolean;
  routing?: DeliveryRouting | null;
  inappDisplay?: InappDisplay;
}

/** A row of the app's previous store (`importRows`). `updatedAt` decides which of two rows of one person wins. */
export interface UserPrefsImport {
  userId: number;
  quietStart: string | null;
  quietEnd: string | null;
  timezone: string;
  criticalBypass: boolean;
  updatedAt: number;
  /** The previous store's routing (`interaction` lot CX0), when it had one; malformed = skipped row. */
  routing?: DeliveryRouting | null;
  /** The previous store's in-app display, when it had one; malformed = skipped row. */
  inappDisplay?: InappDisplay | null;
}

/** Counts of an import: `source = copied + present + skipped` (`consistent`); `conflicts` (a part of `present`): rows of one person that lost to a more recent one in the batch. */
export interface UserPrefsImportCounts {
  source: number;
  copied: number;
  present: number;
  skipped: number;
  conflicts: number;
  consistent: boolean;
}

export const DEFAULT_USER_PREFS: UserPrefsState = { quietHours: null, timezone: 'UTC', criticalBypass: true, routing: null, inappDisplay: DEFAULT_INAPP_DISPLAY, updatedAt: null };

const validUser = (userId: unknown): userId is number => typeof userId === 'number' && Number.isSafeInteger(userId) && userId > 0;

function quietOf(start: string | null, end: string | null): UserPrefsState['quietHours'] {
  return start !== null && end !== null && HHMM.test(start) && HHMM.test(end) ? { start, end } : null;
}

function stateOf(row: ConvUserPrefEntity): UserPrefsState {
  return {
    quietHours: quietOf(row.quietStart, row.quietEnd),
    timezone: row.timezone,
    criticalBypass: row.criticalBypass === true,
    routing: routingOfColumn(row.routing),
    inappDisplay: inappDisplayOfColumn(row.inappDisplay),
    updatedAt: row.updatedAt,
  };
}

function validatedPatch(patch: unknown): UserPrefsPatch {
  if (typeof patch !== 'object' || patch === null || Array.isArray(patch)) throw new ConversationNotifyError('INVALID_INPUT');
  const input = patch as Record<string, unknown>;
  const out: UserPrefsPatch = {};
  if (input.quietHours !== undefined) {
    const quiet = input.quietHours as { start?: unknown; end?: unknown } | null;
    if (quiet !== null && (typeof quiet !== 'object' || typeof quiet.start !== 'string' || typeof quiet.end !== 'string' || !HHMM.test(quiet.start) || !HHMM.test(quiet.end))) {
      throw new ConversationNotifyError('INVALID_INPUT', 'quietHours');
    }
    out.quietHours = quiet === null ? null : { start: quiet.start as string, end: quiet.end as string };
  }
  if (input.timezone !== undefined) {
    if (!isTimeZone(input.timezone)) throw new ConversationNotifyError('INVALID_INPUT', 'timezone');
    out.timezone = input.timezone;
  }
  if (input.criticalBypass !== undefined) {
    if (typeof input.criticalBypass !== 'boolean') throw new ConversationNotifyError('INVALID_INPUT', 'criticalBypass');
    out.criticalBypass = input.criticalBypass;
  }
  return { ...out, ...displayAndRouting(input) };
}

/** The two CX0 fields of a patch (`routing`, `inappDisplay`), checked. */
function displayAndRouting(input: Record<string, unknown>): Pick<UserPrefsPatch, 'routing' | 'inappDisplay'> {
  const out: Pick<UserPrefsPatch, 'routing' | 'inappDisplay'> = {};
  if (input.routing !== undefined) out.routing = parseRouting(input.routing);
  if (input.inappDisplay !== undefined) {
    if (!isInappDisplay(input.inappDisplay)) throw new ConversationNotifyError('INVALID_INPUT', 'inappDisplay');
    out.inappDisplay = input.inappDisplay;
  }
  return out;
}

/**
 * The delivery preferences of the people (`conv_user_pref`, one row per user). No row = the defaults; a row is written when the person saves.
 * `deliveryPrefsOf` is what the notifier hands to the core's `planDelivery`: the table, and when the app bound the optional `CONVERSATION_PREFS` port
 * and it answers, its quiet hours, bypass and routing instead (the time zone always comes from the table). Writes are conditional (insert or
 * ignore, then one UPDATE), the same SQL on Postgres and SQLite.
 */
@Injectable()
export class ConversationNotifyPrefs {
  constructor(
    @InjectRepository(ConvUserPrefEntity) private readonly rows: Repository<ConvUserPrefEntity>,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
    @Optional() @Inject(CONVERSATION_PREFS) private readonly port: ConversationPrefs | null = null,
  ) {}

  async get(userId: number): Promise<UserPrefsState> {
    if (!validUser(userId)) throw new ConversationNotifyError('INVALID_INPUT');
    const row = await this.rows.findOne({ where: { userId } });
    return row === null ? DEFAULT_USER_PREFS : stateOf(row);
  }

  /** Saves the fields given (the others keep their value) and returns the state in force. Malformed input is refused before any write. */
  async update(userId: number, patch: unknown, now = Date.now()): Promise<UserPrefsState> {
    if (!validUser(userId)) throw new ConversationNotifyError('INVALID_INPUT');
    const checked = validatedPatch(patch);
    await this.rows.createQueryBuilder().insert().into(ConvUserPrefEntity).values({ userId, quietStart: null, quietEnd: null, timezone: 'UTC', criticalBypass: true, createdAt: now, updatedAt: now }).orIgnore().execute();
    const set: Partial<ConvUserPrefEntity> = { updatedAt: now };
    if (checked.quietHours !== undefined) {
      set.quietStart = checked.quietHours === null ? null : checked.quietHours.start;
      set.quietEnd = checked.quietHours === null ? null : checked.quietHours.end;
    }
    if (checked.timezone !== undefined) set.timezone = checked.timezone;
    if (checked.criticalBypass !== undefined) set.criticalBypass = checked.criticalBypass;
    if (checked.routing !== undefined) set.routing = routingColumnOf(checked.routing);
    if (checked.inappDisplay !== undefined) set.inappDisplay = checked.inappDisplay;
    await this.rows.createQueryBuilder().update(ConvUserPrefEntity).set(set).where('user_id = :userId', { userId }).execute();
    this.log.trace('conversation.notify.prefs', 'ok', { quiet: checked.quietHours !== undefined, timezone: checked.timezone !== undefined, bypass: checked.criticalBypass !== undefined, routing: checked.routing !== undefined, display: checked.inappDisplay !== undefined });
    return this.get(userId);
  }

  /** The preferences the core plans with, and the zone the notifier converts the clock into. */
  async deliveryPrefsOf(userId: number): Promise<{ prefs: DeliveryPrefs; timezone: string }> {
    const state = await this.get(userId);
    const own: DeliveryPrefs = { criticalBypass: state.criticalBypass, ...(state.quietHours === null ? {} : { quietHours: state.quietHours }), ...(state.routing === null ? {} : { routing: state.routing }) };
    const fromApp = this.port === null ? null : await this.port.deliveryPrefsOf(userId).catch(() => null);
    return { prefs: fromApp ?? own, timezone: state.timezone };
  }

  /**
   * Copies the rows of the app's previous store(s) (a migration): one row per person, the most recent `updatedAt` wins among the rows of one person in the batch
   * (the first of two equal ones), conflicts counted; a person who already has a row here keeps it (never overwritten). Never touches the source. Returns the counts
   * (`consistent` false = do not mark the migration done).
   */
  async importRows(rows: readonly UserPrefsImport[]): Promise<UserPrefsImportCounts> {
    const counts = { source: rows.length, copied: 0, present: 0, skipped: 0, conflicts: 0 };
    const winners = new Map<number, UserPrefsImport>();
    for (const row of rows) {
      if (!this.importable(row)) {
        counts.skipped += 1;
        continue;
      }
      const best = winners.get(row.userId);
      if (best === undefined) winners.set(row.userId, row);
      else {
        counts.conflicts += 1;
        counts.present += 1;
        if (row.updatedAt > best.updatedAt) winners.set(row.userId, row);
      }
    }
    for (const row of winners.values()) {
      if (await this.insertImported(row)) counts.copied += 1;
      else counts.present += 1;
    }
    const consistent = counts.source === counts.copied + counts.present + counts.skipped;
    this.log.trace('conversation.notify.migration', consistent ? 'ok' : 'violation', { what: 'prefs', ...counts });
    return { ...counts, consistent };
  }

  private importable(row: UserPrefsImport): boolean {
    if (!validUser(row.userId) || !isTimeZone(row.timezone) || typeof row.criticalBypass !== 'boolean') return false;
    if (!Number.isSafeInteger(row.updatedAt) || row.updatedAt < 0) return false;
    if (!importedExtrasValid(row)) return false;
    const bothNull = row.quietStart === null && row.quietEnd === null;
    return bothNull || (typeof row.quietStart === 'string' && typeof row.quietEnd === 'string' && HHMM.test(row.quietStart) && HHMM.test(row.quietEnd));
  }

  /** Inserts the imported row; `false` when the person already has one here. */
  private async insertImported(row: UserPrefsImport): Promise<boolean> {
    if ((await this.rows.count({ where: { userId: row.userId } })) > 0) return false;
    try {
      const extras = { routing: routingColumnOf(row.routing ?? null), inappDisplay: row.inappDisplay ?? null };
      await this.rows.insert({ userId: row.userId, quietStart: row.quietStart, quietEnd: row.quietEnd, timezone: row.timezone, criticalBypass: row.criticalBypass, ...extras, createdAt: row.updatedAt, updatedAt: row.updatedAt });
      return true;
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      return false;
    }
  }

  /** The account's row (erasure). */
  async forgetUser(userId: number): Promise<number> {
    if (!validUser(userId)) return 0;
    return (await this.rows.delete({ userId })).affected ?? 0;
  }
}

/** The optional CX0 fields of an imported row: absent or null, or well formed (a routing that parses, a known display). */
function importedExtrasValid(row: UserPrefsImport): boolean {
  if (row.inappDisplay !== undefined && row.inappDisplay !== null && !isInappDisplay(row.inappDisplay)) return false;
  if (row.routing === undefined || row.routing === null) return true;
  try {
    parseRouting(row.routing);
    return true;
  } catch {
    return false;
  }
}
