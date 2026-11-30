/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Injectable } from '@nestjs/common';
import { ConversationLinkService, type IssuedCode } from '../links/ConversationLinkService';
import { TELEGRAM_CHANNEL } from '../telegram/telegramConstants';
import { TelegramFleet } from '../telegram/TelegramFleet';
import type { ConversationChannelBotDto, ConversationChannelDto, ConversationLinkCodeDto } from './channelDtos';
import type { ConversationChannelProvider } from './ChannelProviders';
import { ConversationChannelError } from './channelErrors';

/**
 * Telegram as a channel of `GET /me/channels`: the bots the caller may link through (the operator's, her own) and her links. A link code is issued
 * for ONE of those bots only; any other `instance` (unknown, or someone else's bot) is the same `NOT_FOUND`.
 */
@Injectable()
export class TelegramChannelProvider implements ConversationChannelProvider {
  readonly channel = TELEGRAM_CHANNEL;

  constructor(
    private readonly fleet: TelegramFleet,
    private readonly links: ConversationLinkService,
  ) {}

  /** The bots `userId` may link through: the operator's first, then her own. */
  botsFor(userId: number): ConversationChannelBotDto[] {
    const mine = this.fleet.status().flatMap((bot) => {
      const spec = this.fleet.specOf(bot.instance);
      if (spec === undefined || (spec.ownerUserId !== null && spec.ownerUserId !== userId)) return [];
      return [{ instance: bot.instance, scope: spec.ownerUserId === null ? ('operator' as const) : ('personal' as const), username: bot.username }];
    });
    return mine.sort((a, b) => Number(b.scope === 'operator') - Number(a.scope === 'operator'));
  }

  async describe(userId: number): Promise<ConversationChannelDto> {
    const bots = this.botsFor(userId);
    const links = (await this.links.linksOf(userId, this.channel)).map((link) => ({ id: link.id, instance: link.instance, label: link.label, createdAt: link.createdAt }));
    return { channel: this.channel, available: bots.length > 0, bots, links };
  }

  /** A code for `instance` (absent: the operator's bot, else her own). Shown once. */
  async linkCode(userId: number, instance: string | undefined): Promise<ConversationLinkCodeDto> {
    const bots = this.botsFor(userId);
    const bot = instance === undefined ? bots[0] : bots.find((candidate) => candidate.instance === instance);
    if (bot === undefined) throw new ConversationChannelError(instance === undefined ? 'CHANNEL_UNAVAILABLE' : 'NOT_FOUND');
    const issued: IssuedCode = await this.links.issueCode(userId, this.channel, bot.instance);
    return { code: issued.code, expiresAt: issued.expiresAt, instance: bot.instance, username: bot.username };
  }
}
