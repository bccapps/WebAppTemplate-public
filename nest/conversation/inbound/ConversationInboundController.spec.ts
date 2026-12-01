/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The webhook controller's budget (RB3 C9): `inbound.perMinute` reaches the route's `@Throttle` (per client address and route), the default stays 300,
// a budget that is not a positive integer is refused at `forRoot`. Real Nest app and stock `ThrottlerGuard` (counted by the TCP peer: `loopbackRequest`), a
// recording `InboundWebhooks`.
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import type { INestApplication, Type } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { loopbackRequest as request } from '../../common/testing/privateSocketRequest';
import { carriesBody, ConversationInboundController, INBOUND_WEBHOOK_PATH, queryOf } from './ConversationInboundController';
import { conversationInboundControllers } from './inboundProviders';
import { InboundWebhooks } from './InboundWebhooks';

const apps: INestApplication[] = [];

async function appWith(controller: Type<unknown>) {
  const receive = jest.fn(() => ({ status: 200, contentType: 'text/plain', body: '' }));
  const module = await Test.createTestingModule({
    imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 10_000 }])],
    controllers: [controller],
    providers: [{ provide: InboundWebhooks, useValue: { receive } }, { provide: APP_GUARD, useClass: ThrottlerGuard }],
  }).compile();
  const app = module.createNestApplication();
  apps.push(app);
  await app.init();
  const statuses = async (count: number, path = `${INBOUND_WEBHOOK_PATH}/email/mail`): Promise<number[]> => {
    const out: number[] = [];
    for (let i = 0; i < count; i += 1) out.push((await request(app.getHttpServer()).post(path).send('x')).status);
    return out;
  };
  return { receive, statuses };
}

describe('ConversationInboundController budget', () => {
  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });

  it('answers at most inbound.perMinute calls a minute per client address and route, then 429 without reaching the webhook entry', async () => {
    const [controller] = conversationInboundControllers({ inbound: { perMinute: 2 } });
    const { receive, statuses } = await appWith(controller);
    expect(await statuses(3)).toEqual([200, 200, 429]);
    expect(receive).toHaveBeenCalledTimes(2);
    expect(await statuses(2, `${INBOUND_WEBHOOK_PATH}/slack/T01/events`)).toEqual([200, 200]);
  });

  it('keeps the default budget (300) without perMinute, and two module instances do not share one', async () => {
    const [byDefault] = conversationInboundControllers({ inbound: {} });
    const [tight] = conversationInboundControllers({ inbound: { perMinute: 1 } });
    expect(await (await appWith(byDefault)).statuses(5)).toEqual([200, 200, 200, 200, 200]);
    expect(await (await appWith(ConversationInboundController)).statuses(3)).toEqual([200, 200, 200]);
    expect(await (await appWith(tight)).statuses(2)).toEqual([200, 429]);
    expect(await (await appWith(byDefault)).statuses(2)).toEqual([200, 200]);
  });

  it('refuses a budget that is not a positive integer at forRoot, and declares no controller without inbound', () => {
    for (const perMinute of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => conversationInboundControllers({ inbound: { perMinute } })).toThrow('inbound.perMinute must be a positive integer');
    }
    expect(conversationInboundControllers({})).toEqual([]);
  });
});

describe('ConversationInboundController — the GET handshake (lot C9.5)', () => {
  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });

  async function handshakeApp() {
    const calls: Array<Record<string, unknown>> = [];
    const receive = jest.fn((call: Record<string, unknown>) => (calls.push(call), { status: 200, contentType: 'text/plain', body: '1158201444' }));
    const module = await Test.createTestingModule({ controllers: [ConversationInboundController], providers: [{ provide: InboundWebhooks, useValue: { receive } }] }).compile();
    const app = module.createNestApplication();
    apps.push(app);
    await app.init();
    return { server: app.getHttpServer(), calls };
  }

  it('hands the connector the query (first value of each name), an EMPTY body, the method and the headers; the answer is written as given (text/plain)', async () => {
    const { server, calls } = await handshakeApp();
    const answer = await request(server).get(`${INBOUND_WEBHOOK_PATH}/whatsapp/100000000000001?hub.mode=subscribe&hub.verify_token=a&hub.verify_token=b&hub.challenge=1158201444`);
    expect(answer.status).toBe(200);
    expect(answer.headers['content-type']).toMatch(/^text\/plain/);
    expect(answer.text).toBe('1158201444');
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ channel: 'whatsapp', instance: '100000000000001', method: 'GET', query: { 'hub.mode': 'subscribe', 'hub.verify_token': 'a', 'hub.challenge': '1158201444' } });
    expect(calls[0].rawBody).toEqual(new Uint8Array(0));
    expect(calls[0].route).toBeUndefined();
    await request(server).get(`${INBOUND_WEBHOOK_PATH}/whatsapp/100000000000001/webhook?hub.mode=subscribe`);
    expect(calls[1]).toMatchObject({ route: 'webhook', query: { 'hub.mode': 'subscribe' } });
  });

  it('a GET with a JSON body (the app-wide parser reads it) never forwards that body: only its presence (`bodyOnHandshake`); a POST keeps the parsed body it is refused for', async () => {
    const { server, calls } = await handshakeApp();
    await request(server).get(`${INBOUND_WEBHOOK_PATH}/whatsapp/100000000000001?hub.mode=subscribe`).set('content-type', 'application/json').send('{"a":1}');
    await request(server).get(`${INBOUND_WEBHOOK_PATH}/whatsapp/100000000000001?hub.mode=subscribe`);
    await request(server).post(`${INBOUND_WEBHOOK_PATH}/whatsapp/100000000000001`).set('content-type', 'application/json').send('{"a":1}');
    expect(calls[0].parsedBody).toBeUndefined();
    expect(calls[0].bodyOnHandshake).toBe(true);
    expect(calls[0].rawBody).toEqual(new Uint8Array(0));
    expect(calls[1].parsedBody).toBeUndefined();
    expect(calls[1].bodyOnHandshake).toBeUndefined();
    expect(calls[2].parsedBody).toEqual({ a: 1 });
    expect(calls[2].bodyOnHandshake).toBeUndefined();
  });

  it('carriesBody: a Content-Length above zero or any Transfer-Encoding is a body; no header, 0 or garbage is not', () => {
    expect(carriesBody({ 'content-length': '7' })).toBe(true);
    expect(carriesBody({ 'transfer-encoding': 'chunked' })).toBe(true);
    for (const headers of [{}, { 'content-length': '0' }, { 'content-length': 'x' }, { host: 'a' }]) expect(carriesBody(headers)).toBe(false);
  });

  it('a POST never carries a query (the connector is not handed a handshake it could mistake)', async () => {
    const { server, calls } = await handshakeApp();
    await request(server).post(`${INBOUND_WEBHOOK_PATH}/whatsapp/100000000000001?hub.mode=subscribe&hub.verify_token=a`).send('x');
    expect(calls[0]).toMatchObject({ method: 'POST' });
    expect(calls[0].query).toBeUndefined();
  });

  it('queryOf: strings only, first value, bounded; anything nested or oversized is dropped', () => {
    expect(queryOf({ a: '1', b: ['x', 'y'], c: { d: 'e' }, f: 5, g: 'z'.repeat(3000), h: [] })).toEqual({ a: '1', b: 'x' });
    expect(queryOf(undefined)).toEqual({});
    expect(queryOf(null)).toEqual({});
    expect(queryOf('a=1')).toEqual({});
    const many = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`k${i}`, 'v']));
    expect(Object.keys(queryOf(many))).toHaveLength(16);
  });
});

