/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { httpFailure, type HttpClient, type HttpRequest, type HttpResponse } from '../core/connectors/core/cjs';

/** Telegram asks for about one message per second to one chat: two calls of a bot to the SAME chat start this far apart. */
export const SEND_SPACING_MS = 1_100;
/** Telegram's broadcast limit is about 30 messages per second per bot: calls of one bot, whatever the chats, start at least this far apart (25 per second). */
export const BOT_SPACING_MS = 40;
/** Calls of one bot waiting for their slot at most: past it a call is refused at once (a transient refusal), never queued without bound. */
export const MAX_WAITING_PER_BOT = 200;
/** Longest a call waits for its slot: a longer wait is refused (a transient refusal) rather than held open past the delivery's own deadline. */
export const MAX_WAIT_MS = 30_000;
/** Chats remembered per client for the spacing (the oldest slot is forgotten first; a slot in the past carries no information). */
const CHATS_MAX = 5_000;

export interface SpacingOptions {
  chatSpacingMs?: number;
  botSpacingMs?: number;
  maxWaitingPerBot?: number;
  maxWaitMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

const realSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** The chat a `send`-lane call writes to: the `chat_id` of its JSON body, or of the first field of a multipart upload; '' when it cannot be read (then the bot's own slot is all there is). */
export function chatOf(request: HttpRequest): string {
  try {
    if (request.bodyBytes !== undefined) {
      const head = Buffer.from(request.bodyBytes.subarray(0, 512)).toString('latin1');
      return /name="chat_id"\r\n\r\n(-?[0-9]{1,20})\r\n/.exec(head)?.[1] ?? '';
    }
    const chat = (JSON.parse(request.body ?? '{}') as { chat_id?: unknown }).chat_id;
    return typeof chat === 'number' || typeof chat === 'string' ? String(chat) : '';
  } catch {
    return '';
  }
}

/** A refusal the connector reads as `RATE_LIMITED` (transient, with a `retry_after`): the host redelivers later; nothing was sent. */
function busy(retryAfterSec: number): HttpResponse {
  const body = JSON.stringify({ ok: false, error_code: 429, description: 'Too Many Requests', parameters: { retry_after: retryAfterSec } });
  return { status: 429, body, headers: { 'retry-after': String(retryAfterSec) } };
}

/**
 * Spaces the `send` lane of each bot (`sourceId` `telegram:<bot>:send`; messages, edits, deletes and files): two calls of a bot to the SAME chat start at
 * least `chatSpacingMs` apart, and calls of a bot to any chat at least `botSpacingMs` apart (about 25 a second), so a bot talking to many people is not
 * slowed to one message a second while one chat is never flooded. The slot is reserved synchronously, so concurrent senders queue in order. The queue is
 * bounded: past `maxWaitingPerBot` waiting calls, or a wait longer than `maxWaitMs`, the call is refused with a transient 429 and is NOT sent. Every other
 * lane (the long poll, `getFile`, the button answer) goes straight through. Wraps the framework's own client (no redirect followed, bounded body,
 * failure codes only): this is the one place the spacing lives.
 */
export function spacedHttpClient(inner: HttpClient, options: SpacingOptions = {}): HttpClient {
  const { chatSpacingMs = SEND_SPACING_MS, botSpacingMs = BOT_SPACING_MS, maxWaitingPerBot = MAX_WAITING_PER_BOT, maxWaitMs = MAX_WAIT_MS, now = Date.now, sleep = realSleep } = options;
  const chatSlots = new Map<string, number>();
  const botSlots = new Map<string, number>();
  const waiting = new Map<string, number>();
  return {
    async request(request: HttpRequest): Promise<HttpResponse> {
      const bot = request.sourceId;
      if (!bot.endsWith(':send')) return inner.request(request);
      const chatKey = `${bot}|${chatOf(request)}`;
      const start = Math.max(now(), botSlots.get(bot) ?? 0, chatSlots.get(chatKey) ?? 0);
      const wait = start - now();
      if (wait > maxWaitMs || (waiting.get(bot) ?? 0) >= maxWaitingPerBot) return busy(Math.max(1, Math.ceil(Math.min(wait, maxWaitMs) / 1000)));
      botSlots.set(bot, start + botSpacingMs);
      chatSlots.delete(chatKey);
      chatSlots.set(chatKey, start + chatSpacingMs);
      while (chatSlots.size > CHATS_MAX) chatSlots.delete(chatSlots.keys().next().value as string);
      if (wait > 0) await waitFor(waiting, bot, wait, sleep);
      if (request.signal?.aborted) return httpFailure('TIMEOUT');
      return inner.request(request);
    },
  };
}

async function waitFor(waiting: Map<string, number>, bot: string, ms: number, sleep: (ms: number) => Promise<void>): Promise<void> {
  waiting.set(bot, (waiting.get(bot) ?? 0) + 1);
  try {
    await sleep(ms);
  } finally {
    waiting.set(bot, (waiting.get(bot) ?? 1) - 1);
  }
}
