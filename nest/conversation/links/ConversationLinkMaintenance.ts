/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable } from '@nestjs/common';
import { CONVERSATION_TELEGRAM_OPTIONS, type TelegramRuntimeOptions } from '../telegram/telegramOptions';
import { ConversationLinkService } from './ConversationLinkService';
import { ConversationMessageRefs } from './ConversationMessageRefs';

/** What one retention pass of the link tables deleted. */
export interface LinkPurgeCounts {
  /** `conv_message_ref` rows older than the retention (90 days by default). */
  messageRefs: number;
  /** `conv_link_code` rows past their expiry. */
  linkCodes: number;
}

/**
 * The retention of the Telegram lot's tables, for the module's daily maintenance (`ConversationTicketMaintenance.purge` calls `purge(now)` once a day,
 * on one worker, under the cron lock): sent-message references past `messageRefRetentionMs` and expired link codes. Idempotent; counts only.
 */
@Injectable()
export class ConversationLinkMaintenance {
  constructor(
    private readonly messageRefs: ConversationMessageRefs,
    private readonly links: ConversationLinkService,
    @Inject(CONVERSATION_TELEGRAM_OPTIONS) private readonly options: TelegramRuntimeOptions,
  ) {}

  async purge(now: number = Date.now()): Promise<LinkPurgeCounts> {
    return {
      messageRefs: await this.messageRefs.purgeExpired(now, this.options.messageRefRetentionMs),
      linkCodes: await this.links.purgeCodes(now),
    };
  }
}
