/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Slack's HTTP client (lot C9.2, RB3 b): the host pin, the network guard, the retries by idempotence, and the framework's client conformance.
import { describe, expect, it } from '@jest/globals';
import { fetchHttpClient, type HttpClient, type HttpRequest, type HttpResponse } from '../core/connectors/core/cjs';
import { assertHttpClientConformance } from '../core/connectors/core/cjs/testing';
import { resetThrottleBuckets } from '../../common/utils/throttledFetch';
import { slackHttpClient } from './slackHttpClient';

const call = (url: string, extra: Partial<HttpRequest> = {}): HttpRequest => ({ method: 'POST', url, body: '{}', headers: { authorization: 'Bearer xoxb-FAKE-0000000000' }, sourceId: 'slack:T1:D1', timeoutMs: 2_000, ...extra });

/** A recording client that answers `status` (and counts). */
function recording(status: number): HttpClient & { urls: string[] } {
  const urls: string[] = [];
  return {
    urls,
    request: async (request: HttpRequest): Promise<HttpResponse> => {
      urls.push(request.url);
      return { status, body: JSON.stringify({ ok: status === 200 }), headers: status === 429 ? { 'retry-after': '0' } : {} };
    },
  };
}

describe('slackHttpClient', () => {
  it('calls https://slack.com only: another host, plain http or credentials in the URL are refused before anything is sent', async () => {
    const inner = recording(200);
    const client = slackHttpClient({ client: inner, spacingMs: 0 });
    for (const url of ['https://evil.example/api/chat.postMessage', 'http://slack.com/api/chat.postMessage', 'https://user:pw@slack.com/api/x', 'https://slack.com.evil.example/api/x', 'https://slack.com:444/api/x', 'not a url']) {
      expect((await client.request(call(url))).error).toBe('INVALID_URL');
    }
    expect(inner.urls).toEqual([]);
    expect((await client.request(call('https://slack.com/api/chat.postMessage'))).status).toBe(200);
    expect(inner.urls).toEqual(['https://slack.com/api/chat.postMessage']);
  });

  it('also reads the files of Slack\'s own host, over https only', async () => {
    const inner = recording(200);
    const client = slackHttpClient({ client: inner, spacingMs: 0 });
    const file = 'https://files.slack.com/files-pri/T1-F1/download/voice.m4a';
    expect((await client.request(call(file, { method: 'GET', body: undefined, idempotent: true }))).status).toBe(200);
    for (const url of ['http://files.slack.com/a', 'https://files.slack.com.evil.example/a', 'https://files-origin.slack.com/a']) expect((await client.request(call(url))).error).toBe('INVALID_URL');
    expect(inner.urls).toEqual([file]);
  });

  it('goes through the network guard by default: a name resolving to a private address is refused (ADDRESS_REFUSED), nothing sent', async () => {
    resetThrottleBuckets();
    // `localhost` stands for « slack.com resolved to a private address » (DNS rebinding): the default client refuses it whatever the host pin allows.
    const client = slackHttpClient({ hosts: ['localhost'], spacingMs: 0 });
    expect((await client.request(call('https://localhost/api/chat.postMessage'))).error).toBe('ADDRESS_REFUSED');
  });

  it('never retries a call that would send a second message; retries an idempotent one once on a 5xx', async () => {
    resetThrottleBuckets();
    const failing = recording(503);
    const client = slackHttpClient({ client: failing, spacingMs: 0 });
    expect((await client.request(call('https://slack.com/api/chat.postMessage', { idempotent: false }))).status).toBe(503);
    expect(failing.urls).toHaveLength(1);
    failing.urls.length = 0;
    expect((await client.request(call('https://slack.com/api/chat.update', { idempotent: true }))).status).toBe(503);
    expect(failing.urls).toHaveLength(2);
  });

  it('passes the framework\'s HTTP client conformance (bytes, errors as text, abort) over a loopback server', async () => {
    resetThrottleBuckets();
    await assertHttpClientConformance(slackHttpClient({ client: fetchHttpClient(), hosts: null, spacingMs: 0 }));
  }, 20_000);
});
