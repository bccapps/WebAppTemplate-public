/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Discord's HTTP client (lot C9.3, RB3 b): the host pin, the network guard, the retries by idempotence, nothing of the URL (an interaction token rides in
// a follow-up's URL), a header or a body in a log line, and the framework's client conformance.
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { Logger } from '@nestjs/common';
import { fetchHttpClient, type HttpClient, type HttpRequest, type HttpResponse } from '../core/connectors/core/cjs';
import { assertHttpClientConformance } from '../core/connectors/core/cjs/testing';
import { resetThrottleBuckets } from '../../common/utils/throttledFetch';
import { DISCORD_API_HOST, discordHttpClient } from './channelHttpClient';

const INTERACTION_TOKEN = ['FAKE', 'interaction', 'token', '0123456789abcdef'].join('-');
const call = (url: string, extra: Partial<HttpRequest> = {}): HttpRequest => ({ method: 'POST', url, body: '{"content":"secret text"}', headers: { authorization: 'Bot FAKE.token.value' }, sourceId: 'discord:100000000000000001:send', timeoutMs: 2_000, ...extra });

function recording(status: number): HttpClient & { urls: string[] } {
  const urls: string[] = [];
  return {
    urls,
    request: async (request: HttpRequest): Promise<HttpResponse> => {
      urls.push(request.url);
      return { status, body: '{}', headers: status === 429 ? { 'retry-after': '0' } : {} };
    },
  };
}

describe('discordHttpClient', () => {
  afterEach(() => jest.restoreAllMocks());

  it('calls https://discord.com for the API: another host, plain http or credentials in the URL are refused before anything is sent', async () => {
    const inner = recording(200);
    const client = discordHttpClient({ client: inner, spacingMs: 0 });
    expect(DISCORD_API_HOST).toBe('discord.com');
    for (const url of ['https://evil.example/api/v10/channels/1/messages', 'http://discord.com/api/v10/x', 'https://u:p@discord.com/api/v10/x', 'https://discord.com.evil.example/api/v10/x', 'https://discordapp.com/api/v10/x', 'https://discord.com:8443/api/v10/x', 'nope']) {
      expect((await client.request(call(url))).error).toBe('INVALID_URL');
    }
    expect(inner.urls).toEqual([]);
    expect((await client.request(call('https://discord.com/api/v10/channels/1/messages'))).status).toBe(200);
    // The default port written out is still the default port (the parser drops it: `port` is empty); any other port is refused.
    expect((await client.request(call('https://discord.com:443/api/v10/channels/2/messages'))).status).toBe(200);
    expect(inner.urls).toEqual(['https://discord.com/api/v10/channels/1/messages', 'https://discord.com:443/api/v10/channels/2/messages']);
  });

  it('also reads Discord\'s two file hosts, over https only, and no other host', async () => {
    const inner = recording(200);
    const client = discordHttpClient({ client: inner, spacingMs: 0 });
    const files = ['https://cdn.discordapp.com/attachments/1/2/voice.ogg', 'https://media.discordapp.net/attachments/1/2/photo.png'];
    for (const url of files) expect((await client.request(call(url, { method: 'GET', body: undefined }))).status).toBe(200);
    expect(inner.urls).toEqual(files);
    for (const url of ['http://cdn.discordapp.com/attachments/1/2/x', 'http://media.discordapp.net/attachments/1/2/x', 'https://images-ext-1.discordapp.net/x', 'https://cdn.discordapp.com.evil.example/x']) {
      expect((await client.request(call(url, { method: 'GET', body: undefined }))).error).toBe('INVALID_URL');
    }
    expect(inner.urls).toEqual(files);
  });

  it('goes through the network guard by default: a name resolving to a private address is refused (ADDRESS_REFUSED), nothing sent', async () => {
    resetThrottleBuckets();
    const client = discordHttpClient({ hosts: ['localhost'], spacingMs: 0 });
    expect((await client.request(call('https://localhost/api/v10/channels/1/messages'))).error).toBe('ADDRESS_REFUSED');
  });

  it('never retries a message post; retries an idempotent edit once on a 5xx; never logs the URL (the follow-up\'s token), a header or a body', async () => {
    resetThrottleBuckets();
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const failing = recording(503);
    const client = discordHttpClient({ client: failing, spacingMs: 0 });
    const followUp = `https://discord.com/api/v10/webhooks/100000000000000001/${INTERACTION_TOKEN}`;
    expect((await client.request(call(followUp, { idempotent: false, sourceId: 'discord:100000000000000001:answer' }))).status).toBe(503);
    expect(failing.urls).toHaveLength(1);
    failing.urls.length = 0;
    expect((await client.request(call('https://discord.com/api/v10/channels/1/messages/2', { method: 'PATCH', idempotent: true }))).status).toBe(503);
    expect(failing.urls).toHaveLength(2);
    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).toContain('discord:100000000000000001:answer');
    for (const leak of [INTERACTION_TOKEN, 'webhooks/', 'FAKE.token.value', 'secret text']) expect(logged).not.toContain(leak);
  });

  it('passes the framework\'s HTTP client conformance (bytes, errors as text, abort) over a loopback server', async () => {
    resetThrottleBuckets();
    await assertHttpClientConformance(discordHttpClient({ client: fetchHttpClient(), hosts: null, spacingMs: 0 }));
  }, 20_000);
});
