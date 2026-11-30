/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, UseInterceptors } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { ConversationTicketErrorInterceptor } from './ConversationTicketError';
import { ConversationTicketService } from './ConversationTicketService';
import { ConversationHumanSessionInterceptor, humanUserOf } from './humanSession';
import { parseAnswerBody, parseOpenQuery, parseTicketRef } from './ticketBodies';
import type { ConversationTicketDto } from './ticketDto';

/**
 * `/api/v1/conversation/me/tickets`: the signed-in PERSON's questions. Every route is behind the human-session rule (the app's auth set
 * `req.user`; the injected `ConversationHumanSession` names the person, `local-trust` and every machine principal are refused by default, the
 * same `401` for all) and the error boundary (codes, never a message). A ticket that is not the person's is `404`, like an unknown one. `:id` is the
 * ticket HANDLE (`ticketHandle.ts`: the ticket id is only unique per conversation, so the handle carries both).
 */
@Controller('/api/v1/conversation/me/tickets')
@UseInterceptors(ConversationHumanSessionInterceptor, ConversationTicketErrorInterceptor)
export class ConversationTicketsController {
  constructor(private readonly tickets: ConversationTicketService) {}

  @Get()
  list(@Req() req: Request, @Query('open') open?: string): Promise<ConversationTicketDto[]> {
    parseOpenQuery(open);
    return this.tickets.list(humanUserOf(req));
  }

  @Get(':id')
  ticket(@Req() req: Request, @Param('id') handle: string): Promise<ConversationTicketDto> {
    return this.tickets.get(humanUserOf(req), parseTicketRef(handle));
  }

  @Post(':id/answer')
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  answer(@Req() req: Request, @Param('id') handle: string, @Body() body: unknown): Promise<ConversationTicketDto> {
    const input = parseAnswerBody(body);
    return this.tickets.answer({ ...input, ref: parseTicketRef(handle), userId: humanUserOf(req), request: req });
  }
}
