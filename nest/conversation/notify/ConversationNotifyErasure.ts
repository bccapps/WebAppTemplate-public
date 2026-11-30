/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Injectable } from '@nestjs/common';
import { AccountErasureParticipant, AccountPurgeParticipant, type AccountPurgeColumnRule } from '../../common/types/ExtensionPoints';
import { ConversationNoticeInbox } from './ConversationNoticeInbox';
import { ConversationNotifyPrefs } from './ConversationNotifyPrefs';
import { ConversationNotifyTargets } from './ConversationNotifyTargets';
import { ConversationWebPush } from './ConversationWebPush';

/** The account purge: the box, the preferences, the subscriptions and the targets are the account's own rows, so they are DELETED, never nulled. */
export const CONVERSATION_NOTIFY_PURGE_COLUMN_RULES: readonly AccountPurgeColumnRule[] = [
  { table: 'conv_notice', column: 'user_id', action: 'delete' },
  { table: 'conv_user_pref', column: 'user_id', action: 'delete' },
  { table: 'conv_webpush_subscription', column: 'user_id', action: 'delete' },
  { table: 'conv_notify_target', column: 'user_id', action: 'delete' },
];

/**
 * Account erasure for the notification lot's tables: when an account is closed its box entries (their words may name a person), preferences, Web Push subscriptions
 * (the endpoint is personal data and a capability) and e-mail / webhook targets are deleted. Idempotent. A participant beside `ConversationAccountErasure`, so neither
 * edits the other. The delivery rows of the notifier (`conv_delivery`, `user_id`) are the delivery lot's: `ConversationAccountErasure` deletes them.
 */
@Injectable()
@AccountErasureParticipant()
@AccountPurgeParticipant()
export class ConversationNotifyErasure implements AccountErasureParticipant, AccountPurgeParticipant {
  readonly erasureKey = 'conversation.notify';
  readonly purgeKey = 'conversation.notify';
  readonly purgeColumnRules = CONVERSATION_NOTIFY_PURGE_COLUMN_RULES;

  constructor(
    private readonly inbox: ConversationNoticeInbox,
    private readonly prefs: ConversationNotifyPrefs,
    private readonly webpush: ConversationWebPush,
    private readonly targets: ConversationNotifyTargets,
  ) {}

  async onAccountErased(userId: number): Promise<void> {
    await this.inbox.forgetUser(userId);
    await this.prefs.forgetUser(userId);
    await this.webpush.forgetUser(userId);
    await this.targets.forgetUser(userId);
  }
}
