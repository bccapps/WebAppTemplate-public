/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// WhatsApp's HTTP client (lot C9.5): the host pin (`graph.facebook.com` alone, https, no port, no credentials), the network guard, no retry of a message post,
// nothing of the URL, a header or a body in a log line, and the framework's client conformance.
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { Logger } from '@nestjs/common';
import { fetchHttpClient, type HttpClient, type HttpRequest, type HttpResponse } from '../core/connectors/core/cjs';
import { assertHttpClientConformance } from '../core/connectors/core/cjs/testing';
import { resetThrottleBuckets } from '../../common/utils/throttledFetch';
import { WHATSAPP_API_HOST, whatsappHttpClient } from './whatsappHttpClient';

const call = (url: string, extra: Partial<HttpRequest> = {}): HttpRequest => ({ method: 'POST', url, body: '{"text":{"body":"secret text"}}', headers: { authorization: 'Bearer EAAFAKEtoken0123456789' }, sourceId: 'whatsapp:100000000000001:send', timeoutMs: 2_000, idempotent: false, ...extra });

function recording(status: number): HttpClient & { urls: string[] } {
  const urls: string[] = [];
  return { urls, request: async (request: HttpRequest): Promise<HttpResponse> => (urls.push(request.url), { status, body: '{}', headers: {} }) };
}

describe('whatsappHttpClient', () => {
  afterEach(() => jest.restoreAllMocks());

  it('calls https://graph.facebook.com only: another host, plain http, a port or credentials in the URL are refused before anything is sent', async () => {
    const inner = recording(200);
    const client = whatsappHttpClient({ client: inner, spacingMs: 0 });
    expect(WHATSAPP_API_HOST).toBe('graph.facebook.com');
    for (const url of ['https://evil.example/v23.0/1/messages', 'http://graph.facebook.com/v23.0/1/messages', 'https://u:p@graph.facebook.com/v23.0/1/messages', 'https://graph.facebook.com.evil.example/v23.0/1/messages', 'https://graph.facebook.com:8443/v23.0/1/messages', 'https://graph.facebook.com:444/x', 'https://facebook.com/v23.0/1/messages', 'nope']) {
      expect((await client.request(call(url))).error).toBe('INVALID_URL');
    }
    expect(inner.urls).toEqual([]);
    expect((await client.request(call('https://graph.facebook.com/v23.0/100000000000001/messages'))).status).toBe(200);
    expect(inner.urls).toEqual(['https://graph.facebook.com/v23.0/100000000000001/messages']);
  });

  it('also reads the voice messages of Meta\'s media host, over https only', async () => {
    const inner = recording(200);
    const client = whatsappHttpClient({ client: inner, spacingMs: 0 });
    const file = 'https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=1';
    expect((await client.request(call(file, { method: 'GET', body: undefined, idempotent: true }))).status).toBe(200);
    for (const url of ['http://lookaside.fbsbx.com/a', 'https://lookaside.fbsbx.com.evil.example/a', 'https://fbsbx.com/a']) expect((await client.request(call(url))).error).toBe('INVALID_URL');
    expect(inner.urls).toEqual([file]);
  });

  it('goes through the network guard by default: a name resolving to a private address is refused (ADDRESS_REFUSED), nothing sent', async () => {
    resetThrottleBuckets();
    const client = whatsappHttpClient({ hosts: ['localhost'], spacingMs: 0 });
    expect((await client.request(call('https://localhost/v23.0/1/messages'))).error).toBe('ADDRESS_REFUSED');
  });

  it('never retries a message post, and never logs the URL, a header or a body', async () => {
    resetThrottleBuckets();
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const failing = recording(503);
    const client = whatsappHttpClient({ client: failing, spacingMs: 0 });
    expect((await client.request(call('https://graph.facebook.com/v23.0/100000000000001/messages'))).status).toBe(503);
    expect(failing.urls).toHaveLength(1);
    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).toContain('whatsapp:100000000000001:send');
    for (const leak of ['100000000000001/messages', 'EAAFAKEtoken0123456789', 'secret text']) expect(logged).not.toContain(leak);
  });

  it('passes the framework\'s HTTP client conformance (bytes, errors as text, abort) over a loopback server', async () => {
    resetThrottleBuckets();
    await assertHttpClientConformance(whatsappHttpClient({ client: fetchHttpClient(), hosts: null, spacingMs: 0 }));
  }, 20_000);
});
