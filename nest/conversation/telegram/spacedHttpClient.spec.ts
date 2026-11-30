/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { describe, expect, it } from '@jest/globals';
import type { HttpClient, HttpRequest, HttpResponse } from '../core/connectors/core/cjs';
import { BOT_SPACING_MS, chatOf, SEND_SPACING_MS, spacedHttpClient, type SpacingOptions } from './spacedHttpClient';

const ok: HttpResponse = { status: 200, body: '{}', headers: {} };
const request = (sourceId: string, chat: number | null = 1, signal?: AbortSignal): HttpRequest => ({
  method: 'POST',
  url: 'https://api.telegram.org/botX/sendMessage',
  sourceId,
  ...(chat === null ? {} : { body: JSON.stringify({ chat_id: chat, text: 'hi' }) }),
  ...(signal === undefined ? {} : { signal }),
});

function rig(options: SpacingOptions = {}) {
  let now = 10_000;
  const started: Array<{ sourceId: string; at: number }> = [];
  const waits: number[] = [];
  const inner: HttpClient = { request: async (req) => (started.push({ sourceId: req.sourceId, at: now }), ok) };
  const sleep = async (ms: number): Promise<void> => {
    waits.push(ms);
  };
  return { client: spacedHttpClient(inner, { now: () => now, sleep, ...options }), started, waits, advance: (ms: number) => void (now += ms) };
}

describe('spacedHttpClient', () => {
  it('starts the send calls of one bot to ONE chat one interval apart, in order, and never delays the first', async () => {
    const { client, started, waits } = rig();
    await Promise.all([1, 2, 3].map(() => client.request(request('telegram:424242:send', 7))));
    expect(waits).toEqual([SEND_SPACING_MS, SEND_SPACING_MS * 2]);
    expect(started).toHaveLength(3);
  });

  it('does not slow a bot talking to different chats to the pace of one chat: only the per-bot cap (25 a second) applies', async () => {
    const { client, waits } = rig();
    await Promise.all([1, 2, 3, 4].map((chat) => client.request(request('telegram:424242:send', chat))));
    expect(waits).toEqual([BOT_SPACING_MS, BOT_SPACING_MS * 2, BOT_SPACING_MS * 3]);
  });

  it('keeps each bot on its own clock and lets the other lanes straight through', async () => {
    const { client, waits } = rig();
    await client.request(request('telegram:424242:send'));
    await client.request(request('telegram:515151:send'));
    await client.request(request('telegram:424242:poll'));
    await client.request(request('telegram:424242:answer'));
    await client.request(request('telegram:424242:file'));
    expect(waits).toEqual([]);
  });

  it('waits only what is left of the interval', async () => {
    const { client, waits, advance } = rig();
    await client.request(request('telegram:424242:send'));
    advance(SEND_SPACING_MS - 100);
    await client.request(request('telegram:424242:send'));
    expect(waits).toEqual([100]);
  });

  it('answers TIMEOUT, without sending, when the caller gave up while waiting', async () => {
    const { client, started } = rig();
    await client.request(request('telegram:424242:send'));
    const controller = new AbortController();
    const pending = client.request(request('telegram:424242:send', 1, controller.signal));
    controller.abort();
    expect(await pending).toMatchObject({ status: 0, error: 'TIMEOUT' });
    expect(started).toHaveLength(1);
  });

  it('bounds the queue: past the waiting bound, or a wait longer than the cap, the call is refused with a transient 429 and is not sent', async () => {
    const { client, started } = rig({ maxWaitingPerBot: 2, maxWaitMs: 5_000, sleep: () => new Promise<void>(() => undefined) });
    void client.request(request('telegram:424242:send', 7));
    void client.request(request('telegram:424242:send', 8));
    void client.request(request('telegram:424242:send', 9));
    await Promise.resolve();
    const refused = await client.request(request('telegram:424242:send', 10));
    expect(refused.status).toBe(429);
    expect(JSON.parse(refused.body)).toMatchObject({ ok: false, error_code: 429, parameters: { retry_after: expect.any(Number) } });
    expect(started).toHaveLength(1);
    const slow = rig({ maxWaitMs: 1_000 });
    await slow.client.request(request('telegram:424242:send', 7));
    expect((await slow.client.request(request('telegram:424242:send', 7))).status).toBe(429);
    expect(slow.started).toHaveLength(1);
  });

  it('reads the chat from a JSON body and from the first field of a multipart upload; nothing readable is the bot slot alone', () => {
    expect(chatOf(request('telegram:1:send', 55))).toBe('55');
    expect(chatOf(request('telegram:1:send', null))).toBe('');
    const bytes = Buffer.from('--b\r\nContent-Disposition: form-data; name="chat_id"\r\n\r\n-1001\r\n--b\r\nContent-Disposition: form-data; name="document"; filename="f"\r\n\r\nxx\r\n--b--\r\n');
    expect(chatOf({ method: 'POST', url: 'https://api.telegram.org/botX/sendDocument', sourceId: 'telegram:1:send', bodyBytes: bytes })).toBe('-1001');
    expect(chatOf({ method: 'POST', url: 'u', sourceId: 'telegram:1:send', body: 'not json' })).toBe('');
  });
});
