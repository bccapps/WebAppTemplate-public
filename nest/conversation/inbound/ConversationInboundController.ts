/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Controller, Param, Post, Req, Res, type Type } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../../common/decorators/Public';
import { INBOUND_DEFAULTS } from './inboundOptions';
import { InboundWebhooks, type InboundAnswer } from './InboundWebhooks';

/** The path segment whose bodies the template never parses (`RAW_ONLY_BODY_PATHS`, default `/raw-webhooks`): only the exact bytes reach us. */
export const INBOUND_WEBHOOK_PATH = '/api/v1/conversation/raw-webhooks';

interface RawRequest {
  method?: string;
  headers?: Record<string, string | string[] | undefined>;
  rawBody?: unknown;
  body?: unknown;
}

interface RawResponse {
  status(code: number): RawResponse;
  type(contentType: string): RawResponse;
  send(body: string): unknown;
}

/** The per-route budget of the common limiter: `perMinute` calls a minute per client address (`req.ip`). */
const budgetOf = (perMinute: number) => ({ default: { limit: perMinute, ttl: 60_000 } });

function headersOf(req: RawRequest): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [name, value] of Object.entries(req.headers ?? {})) out[name] = Array.isArray(value) ? value[0] : value;
  return out;
}

/**
 * The webhooks of the channels the app declared (`inbound.instances`): `POST …/raw-webhooks/<channel>/<instance>[/<route>]` (e-mail: one route; Slack:
 * `events`, `interactivity`, `commands`). Public (the signature IS the authentication), rate-limited per client address. Only `req.rawBody`, the method and
 * the headers are read here; the answer is written as the channel expects it (a text challenge, an empty 200), never through the app's interceptors.
 * `forRoot` registers `inboundControllerOf(inbound.perMinute)`, this class under the app's budget; alone, it keeps the default one.
 */
@Controller(INBOUND_WEBHOOK_PATH)
@Throttle(budgetOf(INBOUND_DEFAULTS.perMinute))
export class ConversationInboundController {
  constructor(private readonly webhooks: InboundWebhooks) {}

  @Public()
  @Post(':channel/:instance')
  single(@Param('channel') channel: string, @Param('instance') instance: string, @Req() req: RawRequest, @Res() res: RawResponse): void {
    this.answer(res, this.webhooks.receive(this.callOf(channel, instance, undefined, req)));
  }

  @Public()
  @Post(':channel/:instance/:route')
  routed(@Param('channel') channel: string, @Param('instance') instance: string, @Param('route') route: string, @Req() req: RawRequest, @Res() res: RawResponse): void {
    this.answer(res, this.webhooks.receive(this.callOf(channel, instance, route, req)));
  }

  private callOf(channel: string, instance: string, route: string | undefined, req: RawRequest) {
    return { channel, instance, ...(route === undefined ? {} : { route }), method: req.method ?? 'POST', headers: headersOf(req), rawBody: req.rawBody, parsedBody: req.body };
  }

  private answer(res: RawResponse, answer: InboundAnswer): void {
    res.status(answer.status).type(answer.contentType).send(answer.body);
  }
}

/**
 * The webhook controller under the app's budget (`inbound.perMinute`, RB3 C9): a subclass of its own per module instance, whose class-level `@Throttle`
 * overrides the default one (nothing global is changed: two apps of one process keep their own budgets).
 */
export function inboundControllerOf(perMinute: number): Type<ConversationInboundController> {
  @Controller(INBOUND_WEBHOOK_PATH)
  @Throttle(budgetOf(perMinute))
  class BudgetedConversationInboundController extends ConversationInboundController {}
  return BudgetedConversationInboundController;
}
