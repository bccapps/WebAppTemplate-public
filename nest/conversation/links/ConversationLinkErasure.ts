/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Injectable } from '@nestjs/common';
// One name, two meanings each: the class decorator (value) and the interface it promises (type).
import { AccountErasureParticipant, AccountPurgeParticipant, type AccountPurgeColumnRule } from '../../common/types/ExtensionPoints';
import { ConversationLinkService } from './ConversationLinkService';
import { ConversationMessageRefs } from './ConversationMessageRefs';

/** The account purge: links, link codes and sent-message references are the account's own rows, so they are DELETED, never nulled. */
export const CONVERSATION_LINK_PURGE_COLUMN_RULES: readonly AccountPurgeColumnRule[] = [
  { table: 'conv_channel_link', column: 'user_id', action: 'delete' },
  { table: 'conv_link_code', column: 'user_id', action: 'delete' },
  { table: 'conv_message_ref', column: 'user_id', action: 'delete' },
];

/**
 * Account erasure for the Telegram lot's tables: when an account is closed its links (the chat id is personal data), pending codes and message
 * references are deleted. Idempotent. A second participant beside `ConversationAccountErasure` (the delivery lot's), so neither edits the other.
 */
@Injectable()
@AccountErasureParticipant()
@AccountPurgeParticipant()
export class ConversationLinkErasure implements AccountErasureParticipant, AccountPurgeParticipant {
  readonly erasureKey = 'conversation.links';
  readonly purgeKey = 'conversation.links';
  readonly purgeColumnRules = CONVERSATION_LINK_PURGE_COLUMN_RULES;

  constructor(
    private readonly links: ConversationLinkService,
    private readonly messageRefs: ConversationMessageRefs,
  ) {}

  async onAccountErased(userId: number): Promise<void> {
    await this.links.forgetUser(userId);
    await this.messageRefs.forgetUser(userId);
  }
}
