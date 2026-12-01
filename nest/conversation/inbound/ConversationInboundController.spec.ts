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
import { ConversationInboundController, INBOUND_WEBHOOK_PATH } from './ConversationInboundController';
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
