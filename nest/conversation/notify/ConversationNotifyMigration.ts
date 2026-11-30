/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Injectable } from '@nestjs/common';
import { ConversationNotifyPrefs, type UserPrefsImport, type UserPrefsImportCounts } from './ConversationNotifyPrefs';
import { ConversationNotifyTargets, type NotifyTargetImport, type NotifyTargetImportCounts } from './ConversationNotifyTargets';
import { ConversationWebPush, type WebPushImport, type WebPushImportCounts } from './ConversationWebPush';

/**
 * The migration of an app's previous notification tables, generic (the app READS its rows and passes them; the module never reads another module's tables).
 * Every function is idempotent (the unique key of the target decides), never modifies or reads a source, and returns counts with `source = copied + present + skipped`
 * (`consistent`; a violation trace `conversation.notify.migration` when not: do not mark the migration done). A person's data already here is never overwritten.
 * The VAPID pair is NOT migrated: the new notifier reads the SAME pair by reference (`notify.webpush.secretRef`), so the existing subscriptions keep working.
 */
@Injectable()
export class ConversationNotifyMigration {
  constructor(
    private readonly webpush: ConversationWebPush,
    private readonly prefs: ConversationNotifyPrefs,
    private readonly targets: ConversationNotifyTargets,
  ) {}

  /** Subscriptions (`endpoint` is the key: one already here is `present`). */
  importWebPushSubscriptions(rows: readonly WebPushImport[]): Promise<WebPushImportCounts> {
    return this.webpush.importRows(rows);
  }

  /** Preferences (one row per person; the most recent `updatedAt` wins in the batch, conflicts counted; a person who has a row here keeps it). */
  importUserPrefs(rows: readonly UserPrefsImport[]): Promise<UserPrefsImportCounts> {
    return this.prefs.importRows(rows);
  }

  /** E-mail (verified only) and webhook targets, with the REFERENCE of a webhook's signing key (never the key). */
  importChannelTargets(rows: readonly NotifyTargetImport[]): Promise<NotifyTargetImportCounts> {
    return this.targets.importRows(rows);
  }
}
