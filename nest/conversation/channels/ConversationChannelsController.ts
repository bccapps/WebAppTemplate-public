/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Body, Controller, Delete, Get, HttpCode, Param, Post, Req, UseInterceptors } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ConversationLinkService } from '../links/ConversationLinkService';
import { ConversationHumanSessionInterceptor, humanUserOf } from '../tickets/humanSession';
import type { ConversationChannelDto, ConversationLinkCodeDto } from './channelDtos';
import { parseChannelName, parseInstanceBody, parseLinkCodeBody, parseLinkId } from './channelBodies';
import { ConversationChannelError, ConversationChannelErrorInterceptor } from './channelErrors';
import { ChannelProviders } from './ChannelProviders';
import { TelegramChannelProvider } from './TelegramChannelProvider';

const TEN_PER_MINUTE = { default: { limit: 10, ttl: 60_000 } };

/**
 * The signed-in user's channel routes (`/api/v1/conversation/me/channels`), a family opted into with `routes.channels`: a person only, on EVERY route, by the
 * module's human-session rule (`CONVERSATION_HUMAN_SESSION`, the same as the tickets routes: by default a user session, never an API token, a service key, a
 * machine credential, the admin key or local trust; an app's desktop flavour supplies its own rule). Every id is scoped to that person: another user's link
 * is `404`, the same as an unknown one.
 */
@Controller('/api/v1/conversation/me/channels')
@UseInterceptors(ConversationHumanSessionInterceptor, ConversationChannelErrorInterceptor)
export class ConversationChannelsController {
  constructor(
    private readonly channels: ChannelProviders,
    private readonly telegram: TelegramChannelProvider,
    private readonly links: ConversationLinkService,
  ) {}

  @Get()
  list(@Req() req: unknown): Promise<ConversationChannelDto[]> {
    return this.channels.list(humanUserOf(req as object));
  }

  @Post('telegram/link-code')
  @Throttle(TEN_PER_MINUTE)
  linkCode(@Req() req: unknown, @Body() body: unknown): Promise<ConversationLinkCodeDto> {
    return this.telegram.linkCode(humanUserOf(req as object), parseLinkCodeBody(body).instance);
  }

  @Delete('telegram/links/:linkId')
  @HttpCode(200)
  async unlink(@Req() req: unknown, @Param('linkId') linkId: string): Promise<ConversationChannelDto> {
    const userId = humanUserOf(req as object);
    await this.links.unlink(userId, parseLinkId(linkId));
    return this.telegram.describe(userId);
  }

  /** Lots C9.1, C9.2: a code for a channel linked by code (Slack, e-mail…); a channel without codes, or unknown, is `404`. */
  @Post(':channel/link-code')
  @Throttle(TEN_PER_MINUTE)
  channelLinkCode(@Req() req: unknown, @Param('channel') channel: string, @Body() body: unknown): Promise<ConversationLinkCodeDto> {
    const provider = this.channels.providerOf(parseChannelName(channel));
    if (provider?.linkCode === undefined) throw new ConversationChannelError('NOT_FOUND');
    return provider.linkCode(humanUserOf(req as object), parseInstanceBody(body).instance);
  }

  /** Lots C9.1, C9.2: removes one of my links of that channel (another's, unknown, of another channel or malformed: the same `404`). */
  @Delete(':channel/links/:linkId')
  @HttpCode(200)
  async channelUnlink(@Req() req: unknown, @Param('channel') channel: string, @Param('linkId') linkId: string): Promise<ConversationChannelDto> {
    const provider = this.channels.providerOf(parseChannelName(channel));
    if (provider === undefined) throw new ConversationChannelError('NOT_FOUND');
    const userId = humanUserOf(req as object);
    await this.links.unlink(userId, parseLinkId(linkId), provider.channel);
    return provider.describe(userId);
  }
}
