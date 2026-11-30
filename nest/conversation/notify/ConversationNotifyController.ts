/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Body, Controller, Get, HttpCode, Optional, Param, Post, Put, Query, Req, UseInterceptors } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { QUESTION_NOTICE_TYPE } from '../api/questionKeys';
import { ConversationHumanSessionInterceptor, humanUserOf } from '../tickets/humanSession';
import { ConversationTicketService } from '../tickets/ConversationTicketService';
import { ConversationNoticeInbox } from './ConversationNoticeInbox';
import { ConversationNotifyPrefsView } from './ConversationNotifyPrefsView';
import { ConversationWebPush } from './ConversationWebPush';
import type { ConversationInboxDto, ConversationNoticeDto, ConversationNoticeListDto, ConversationNotifyPrefsDto, ConversationWebPushDto } from './notifyDtos';
import { ConversationNotifyErrorInterceptor } from './notifyErrors';

const THIRTY_PER_MINUTE = { default: { limit: 30, ttl: 60_000 } };
const TEN_PER_MINUTE = { default: { limit: 10, ttl: 60_000 } };
const SIXTY_PER_MINUTE = { default: { limit: 60, ttl: 60_000 } };

/** `?unread=1` and `?limit=<1..100>` are the only parameters; any other value is ignored (the defaults apply). */
function listOptions(unread: unknown, limit: unknown): { unreadOnly: boolean; limit?: number } {
  const parsed = typeof limit === 'string' && /^[0-9]{1,3}$/.test(limit) ? Number(limit) : undefined;
  return { unreadOnly: unread === '1', ...(parsed === undefined ? {} : { limit: parsed }) };
}

/**
 * The signed-in person's notification routes (`/api/v1/conversation/me/{prefs,webpush,notices}`), a family opted into with `routes.notify`: a PERSON only, on EVERY route, by
 * the module's human-session rule (`CONVERSATION_HUMAN_SESSION`: by default a user session, never an API token, a service key, a machine credential, the admin key or local
 * trust; an app's desktop flavour supplies its own rule). Every id and every row is scoped to that person: another person's notice is `404`, the same as an unknown one;
 * another person's Web Push endpoint is untouched and answers like an unknown one. `POST /webpush/unsubscribe` takes the endpoint in the BODY only: an endpoint is a capability
 * (whoever holds it can address that browser), so it never travels in a URL that access logs, proxies and browser history keep. `GET /inbox` (lot CX0) is the box of a header
 * badge or an app host: the person's open questions (only with the `tickets` family: its service is optional here) and unread notices; with the tickets family on, the box
 * entries of questions are left out of it (the questions themselves are listed).
 */
@Controller('/api/v1/conversation/me')
@UseInterceptors(ConversationHumanSessionInterceptor, ConversationNotifyErrorInterceptor)
export class ConversationNotifyController {
  constructor(
    private readonly view: ConversationNotifyPrefsView,
    private readonly webpush: ConversationWebPush,
    private readonly inbox: ConversationNoticeInbox,
    @Optional() private readonly tickets?: ConversationTicketService,
  ) {}

  @Get('prefs')
  prefs(@Req() req: unknown): Promise<ConversationNotifyPrefsDto> {
    return this.view.read(humanUserOf(req as object));
  }

  @Put('prefs')
  @Throttle(THIRTY_PER_MINUTE)
  updatePrefs(@Req() req: unknown, @Body() body: unknown): Promise<ConversationNotifyPrefsDto> {
    return this.view.update(humanUserOf(req as object), body);
  }

  @Get('webpush')
  webpushState(@Req() req: unknown): Promise<ConversationWebPushDto> {
    return this.view.webpushOf(humanUserOf(req as object));
  }

  @Post('webpush')
  @HttpCode(200)
  @Throttle(TEN_PER_MINUTE)
  async subscribe(@Req() req: unknown, @Body() body: unknown): Promise<ConversationWebPushDto> {
    const userId = humanUserOf(req as object);
    await this.webpush.subscribe(userId, body);
    return this.view.webpushOf(userId);
  }

  @Post('webpush/unsubscribe')
  @HttpCode(200)
  @Throttle(TEN_PER_MINUTE)
  async unsubscribe(@Req() req: unknown, @Body() body: unknown): Promise<ConversationWebPushDto> {
    const userId = humanUserOf(req as object);
    const endpoint = typeof body === 'object' && body !== null ? (body as { endpoint?: unknown }).endpoint : undefined;
    await this.webpush.unsubscribe(userId, endpoint);
    return this.view.webpushOf(userId);
  }

  @Get('notices')
  notices(@Req() req: unknown, @Query('unread') unread?: string, @Query('limit') limit?: string): Promise<ConversationNoticeListDto> {
    return this.inbox.list(humanUserOf(req as object), listOptions(unread, limit));
  }

  @Get('inbox')
  async box(@Req() req: unknown): Promise<ConversationInboxDto> {
    const userId = humanUserOf(req as object);
    const tickets = this.tickets === undefined ? [] : await this.tickets.list(userId);
    const { notices, unread } = await this.inbox.list(userId, { unreadOnly: true, ...(this.tickets === undefined ? {} : { excludeType: QUESTION_NOTICE_TYPE }) });
    return { tickets, notices, unread };
  }

  @Get('notices/:id')
  notice(@Req() req: unknown, @Param('id') id: string): Promise<ConversationNoticeDto> {
    return this.inbox.get(humanUserOf(req as object), id);
  }

  @Post('notices/read')
  @HttpCode(200)
  @Throttle(SIXTY_PER_MINUTE)
  readMany(@Req() req: unknown, @Body() body: unknown): Promise<{ read: number; unread: number }> {
    return this.inbox.markManyRead(humanUserOf(req as object), body);
  }

  @Post('notices/:id/read')
  @HttpCode(200)
  @Throttle(SIXTY_PER_MINUTE)
  read(@Req() req: unknown, @Param('id') id: string): Promise<ConversationNoticeDto> {
    return this.inbox.markRead(humanUserOf(req as object), id);
  }
}
