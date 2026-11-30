/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Injectable } from '@nestjs/common';
import { isLinkCode } from '../core/connectors/telegram/cjs';
import type { IngestedUpdate } from '../core/connectors/core/cjs';
import { ConversationLinkService } from '../links/ConversationLinkService';
import type { TelegramUpdateContext, TelegramUpdateHandler } from './TelegramUpdateRouter';
import { TELEGRAM_CHANNEL } from './telegramConstants';

/**
 * `/start <code>` where the argument has the shape of a link code: consumed by the link service, whatever the outcome (the app's own `/start`
 * handler never sees a code). The code is never traced nor passed on. A plain `/start`, or one whose argument is not a code shape, is left to the
 * app's handlers. The answer to the person (« linked », « code expired »…) is the app's: it listens on `ConversationLinkListeners`.
 */
@Injectable()
export class TelegramLinkStartHandler implements TelegramUpdateHandler {
  constructor(private readonly links: ConversationLinkService) {}

  async handle(update: IngestedUpdate, context: TelegramUpdateContext): Promise<boolean> {
    if (update.type !== 'inbound' || update.inbound.input.type !== 'command') return false;
    const { name, args } = update.inbound.input;
    if (name !== 'start' || args.length !== 1 || !isLinkCode(args[0])) return false;
    const address = update.reply?.address;
    if (address === undefined) return false;
    await this.links.redeem({
      channel: TELEGRAM_CHANNEL,
      instance: context.instance,
      code: args[0],
      senderRef: update.inbound.sender.ref,
      address,
      ...(update.senderLabel === undefined ? {} : { label: update.senderLabel }),
      ...(update.lang === undefined ? {} : { lang: update.lang }),
    });
    return true;
  }
}
