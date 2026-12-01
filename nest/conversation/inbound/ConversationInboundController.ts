/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Controller, Get, Param, Post, Req, Res, type Type } from '@nestjs/common';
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
  query?: unknown;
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

/** Whether the headers announce a request body (`Content-Length` above zero, or any `Transfer-Encoding`). */
export function carriesBody(headers: Readonly<Record<string, string | undefined>>): boolean {
  const length = Number(headers['content-length']);
  return (Number.isFinite(length) && length > 0) || headers['transfer-encoding'] !== undefined;
}

/** The most query parameters and the longest value a handshake hands over (a verification has three short ones): anything beyond is dropped, never an error. */
const QUERY_NAMES_MAX = 16;
const QUERY_VALUE_MAX = 2048;
const NO_BYTES = new Uint8Array(0);

/** The first string value of each query parameter (`?a=1&a=2` → `a: '1'`; a nested object or a non-string is dropped), bounded. Pure. */
export function queryOf(query: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (typeof query !== 'object' || query === null) return out;
  for (const [name, value] of Object.entries(query as Record<string, unknown>).slice(0, QUERY_NAMES_MAX)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (typeof first === 'string' && first.length <= QUERY_VALUE_MAX) out[name] = first;
  }
  return out;
}

/**
 * The webhooks of the channels the app declared (`inbound.instances`): `POST …/raw-webhooks/<channel>/<instance>[/<route>]` (e-mail: one route; Slack:
 * `events`, `interactivity`, `commands`) and, for the channels that verify their URL first (WhatsApp, lot C9.5), the same path by `GET` — the unsigned
 * handshake, whose query string is handed to the connector and nothing else. Public (the signature IS the authentication), rate-limited per client address.
 * Only `req.rawBody`, the method, the headers (and a `GET`'s query) are read here; the answer is written as the channel expects it (a text challenge, an
 * empty 200), never through the app's interceptors.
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
  @Get(':channel/:instance')
  verifySingle(@Param('channel') channel: string, @Param('instance') instance: string, @Req() req: RawRequest, @Res() res: RawResponse): void {
    this.answer(res, this.webhooks.receive(this.callOf(channel, instance, undefined, req)));
  }

  @Public()
  @Get(':channel/:instance/:route')
  verifyRouted(@Param('channel') channel: string, @Param('instance') instance: string, @Param('route') route: string, @Req() req: RawRequest, @Res() res: RawResponse): void {
    this.answer(res, this.webhooks.receive(this.callOf(channel, instance, route, req)));
  }

  @Public()
  @Post(':channel/:instance/:route')
  routed(@Param('channel') channel: string, @Param('instance') instance: string, @Param('route') route: string, @Req() req: RawRequest, @Res() res: RawResponse): void {
    this.answer(res, this.webhooks.receive(this.callOf(channel, instance, route, req)));
  }

  private callOf(channel: string, instance: string, route: string | undefined, req: RawRequest) {
    const method = req.method ?? 'POST';
    const verb = method.toUpperCase();
    const bodyless = verb === 'GET' || verb === 'HEAD';
    const headers = headersOf(req);
    // A `GET` / `HEAD` carries no body: whatever the app-wide parser made of one (Express 5 parses a `GET` body) is never forwarded, only its presence is
    // (`bodyOnHandshake`, a refusal traced at info level): an anonymous caller cannot make the module's own parser look like a violation. A `POST` is its
    // raw bytes alone, and a body parsed before us stays the violation `READ_BEFORE_VERIFIED`.
    return {
      channel,
      instance,
      ...(route === undefined ? {} : { route }),
      method,
      headers,
      rawBody: bodyless ? NO_BYTES : req.rawBody,
      parsedBody: bodyless ? undefined : req.body,
      ...(bodyless && carriesBody(headers) ? { bodyOnHandshake: true } : {}),
      ...(verb === 'GET' ? { query: queryOf(req.query) } : {}),
    };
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
