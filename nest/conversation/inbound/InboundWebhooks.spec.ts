/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The webhook entry (lots C9.1, C9.2, RB3 a): a call is answered from its signature alone, verified on the raw bytes BEFORE anything is read; one uniform
// refusal; Slack's answer at once (the handlers run after); nothing parsed before us. Real Slack and e-mail connectors, a recording router.
import { beforeAll, describe, expect, it, jest } from '@jest/globals';
import { createHmac, randomBytes } from 'node:crypto';
import { maskKnownSecrets, type Connector, type IngestedUpdate } from '../core/connectors/core/cjs';
import { EmailConnector, HmacInboundAdapter } from '../core/connectors/email/cjs';
import { SlackConnector } from '../core/connectors/slack/cjs';
import { ConversationKeyService } from '../host/ConversationKeyService';
import type { ConversationLog, ConversationTraceOutcome } from '../ports';
import { useTestKeyEnv } from '../testing/conversationHarness';
import type { InboundInstance, InboundInstances } from './InboundInstances';
import { resolveInboundOptions } from './inboundOptions';
import type { InboundUpdateContext, InboundUpdateRouter } from './InboundUpdateRouter';
import { BUSY, InboundWebhooks, REFUSED } from './InboundWebhooks';

const TEAM = 'T0TEST01';
const SIGNING = randomBytes(16).toString('hex');
const RELAY = randomBytes(32).toString('hex');
const TOKEN = ['xoxb', 'FAKE', 'webhooks', 'EXAMPLE'].join('-');

const slackSigned = (body: string, timestamp = Math.floor(Date.now() / 1000), secret = SIGNING, type = 'application/json') => ({
  'content-type': type,
  'x-slack-request-timestamp': String(timestamp),
  'x-slack-signature': `v0=${createHmac('sha256', secret).update(`v0:${timestamp}:${body}`).digest('hex')}`,
});
const mailSigned = (body: string, timestamp = Math.floor(Date.now() / 1000), key = RELAY) => ({
  'content-type': 'application/json',
  'x-vx-mail-timestamp': String(timestamp),
  'x-vx-mail-signature': `sha256=${createHmac('sha256', key).update(`${timestamp}.${body}`).digest('hex')}`,
});
const dm = (text: string, eventId = 'Ev01') =>
  JSON.stringify({ team_id: TEAM, type: 'event_callback', event_id: eventId, event: { type: 'message', channel_type: 'im', channel: 'D01', user: 'U01', text, ts: '1700000000.000100' } });

interface Rig {
  webhooks: InboundWebhooks;
  traces: Array<{ check: string; outcome: ConversationTraceOutcome; fields: Record<string, unknown> }>;
  dispatched: IngestedUpdate[];
  slack: SlackConnector;
  email: EmailConnector;
  router: InboundUpdateRouter;
}

function rig(maxQueued = 200): Rig {
  const traces: Rig['traces'] = [];
  const log: ConversationLog = { trace: (check, outcome, fields = {}) => void traces.push({ check, outcome, fields }) };
  const slack = new SlackConnector({ token: TOKEN, signingSecret: SIGNING, teamId: TEAM, http: { request: async () => ({ status: 200, body: '{"ok":true}', headers: {} }) }, redactor: maskKnownSecrets });
  const email = new EmailConnector({
    instance: 'mail',
    sender: { sendEmail: async () => ({ success: false }) },
    links: { linkFor: () => null, verify: () => ({ ok: false, code: 'LINK_BAD_BASE' }) },
    inbound: new HmacInboundAdapter({ secret: RELAY, now: () => Date.now() }),
    messageIdDomain: 'hub.example',
    messageIdKey: randomBytes(32),
    fallbackSubject: 'x',
  });
  const running: Record<string, InboundInstance> = {
    [`slack:${TEAM}`]: { channel: 'slack', instance: TEAM, connector: slack, label: null, address: null },
    'email:mail': { channel: 'email', instance: 'mail', connector: email, label: null, address: null },
  };
  const instances = { get: (channel: string, instance: string) => running[`${channel}:${instance}`] } as unknown as InboundInstances;
  const dispatched: IngestedUpdate[] = [];
  const router = {
    contextFor: (channel: string, connector: Connector, route: string, now: number) => ({ channel, instance: connector.instance, connector, route, now }) as unknown as InboundUpdateContext,
    dispatch: async (update: IngestedUpdate) => {
      dispatched.push(update);
      return 'handled' as const;
    },
  } as unknown as InboundUpdateRouter;
  const options = { ...resolveInboundOptions(), maxQueued };
  return { webhooks: new InboundWebhooks(instances, router, new ConversationKeyService(), options, log), traces, dispatched, slack, email, router };
}

const call = (channel: string, instance: string, route: string | undefined, body: string, headers: Record<string, string>, parsedBody: unknown = undefined) => ({
  channel,
  instance,
  ...(route === undefined ? {} : { route }),
  method: 'POST',
  headers,
  rawBody: Buffer.from(body),
  parsedBody,
});

describe('InboundWebhooks', () => {
  beforeAll(() => useTestKeyEnv());

  it('answers Slack at once (an empty 200) and hands the update to the router only after the answer', async () => {
    const { webhooks, dispatched } = rig();
    const body = dm('bonjour');
    const answer = webhooks.receive(call('slack', TEAM, 'events', body, slackSigned(body)));
    expect(answer).toEqual({ status: 200, contentType: 'text/plain', body: '' });
    expect(dispatched).toHaveLength(0);
    await webhooks.idle();
    expect(dispatched).toEqual([expect.objectContaining({ type: 'inbound', instance: TEAM })]);
  });

  it('answers the URL check with its challenge, as text', () => {
    const { webhooks, dispatched } = rig();
    const body = JSON.stringify({ type: 'url_verification', challenge: 'abc-123' });
    expect(webhooks.receive(call('slack', TEAM, 'events', body, slackSigned(body)))).toEqual({ status: 200, contentType: 'text/plain', body: 'abc-123' });
    expect(dispatched).toHaveLength(0);
  });

  it('verifies the signature BEFORE anything is read: a bad or missing signature, a stale timestamp, an altered body never reach the decoder nor the parser', async () => {
    const { webhooks, dispatched, slack, traces } = rig();
    const decode = jest.spyOn(slack, 'decodeBody');
    const parse = jest.spyOn(slack, 'parseUpdate');
    const body = dm('forged');
    const stale = Math.floor(Date.now() / 1000) - 600;
    const answers = [
      webhooks.receive(call('slack', TEAM, 'events', body, slackSigned(body, undefined, randomBytes(16).toString('hex')))),
      webhooks.receive(call('slack', TEAM, 'events', body, { 'content-type': 'application/json' })),
      webhooks.receive(call('slack', TEAM, 'events', body, slackSigned(body, stale))),
      webhooks.receive(call('slack', TEAM, 'events', `${body} `, slackSigned(body))),
      // Not even JSON, signed by a stranger: refused on the signature, the bytes are never decoded.
      webhooks.receive(call('slack', TEAM, 'events', '{oops', slackSigned('{oops', undefined, 'x'.repeat(32)))),
    ];
    for (const answer of answers) expect(answer).toBe(REFUSED);
    expect(decode).not.toHaveBeenCalled();
    expect(parse).not.toHaveBeenCalled();
    await webhooks.idle();
    expect(dispatched).toHaveLength(0);
    expect(traces.filter((trace) => trace.check === 'conversation.channel.slack.refused').map((trace) => trace.fields.code)).toEqual(['BAD_SIGNATURE', 'MISSING_SIGNATURE', 'STALE_TIMESTAMP', 'BAD_SIGNATURE', 'BAD_SIGNATURE']);
  });

  it('refuses a body some parser already read (a JSON or form parser ran before the signature check): violation, nothing handed to the connector', async () => {
    const { webhooks, dispatched, slack, traces } = rig();
    const verify = jest.spyOn(slack, 'verifyWebhook');
    const body = dm('parsed');
    expect(webhooks.receive(call('slack', TEAM, 'events', body, slackSigned(body), JSON.parse(body)))).toBe(REFUSED);
    expect(webhooks.receive(call('slack', TEAM, 'events', body, slackSigned(body), 'payload=1'))).toBe(REFUSED);
    expect(verify).not.toHaveBeenCalled();
    await webhooks.idle();
    expect(dispatched).toHaveLength(0);
    expect(traces).toEqual(expect.arrayContaining([expect.objectContaining({ check: 'conversation.channel.slack.refused', outcome: 'violation', fields: { code: 'READ_BEFORE_VERIFIED' } })]));
    // Bytes, an empty object or nothing are what the raw-only path leaves: fine.
    expect(webhooks.receive(call('slack', TEAM, 'events', body, slackSigned(body), {})).status).toBe(200);
  });

  it('gives the same refusal to an unknown channel, route or instance, and to a call without its raw bytes', () => {
    const { webhooks } = rig();
    const body = dm('x');
    const headers = slackSigned(body);
    expect(webhooks.receive(call('discord', TEAM, 'events', body, headers))).toBe(REFUSED);
    expect(webhooks.receive(call('slack', TEAM, 'payload', body, headers))).toBe(REFUSED);
    expect(webhooks.receive(call('slack', TEAM, undefined, body, headers))).toBe(REFUSED);
    expect(webhooks.receive(call('slack', 'T0OTHER1', 'events', body, headers))).toBe(REFUSED);
    expect(webhooks.receive(call('slack', '../etc', 'events', body, headers))).toBe(REFUSED);
    expect(webhooks.receive({ ...call('slack', TEAM, 'events', body, headers), rawBody: body })).toBe(REFUSED);
  });

  it('takes no Discord call, the application listed or not: it is polled (`UNKNOWN_ROUTE`, like Matrix)', async () => {
    const { webhooks, dispatched, traces } = rig();
    const body = '{"type":1}';
    for (const route of [undefined, 'interactions']) expect(webhooks.receive(call('discord', '100000000000000001', route, body, { 'content-type': 'application/json' }))).toBe(REFUSED);
    await webhooks.idle();
    expect(dispatched).toHaveLength(0);
    expect(traces.filter((trace) => trace.check === 'conversation.channel.discord.refused').map((trace) => trace.fields.code)).toEqual(['UNKNOWN_ROUTE', 'UNKNOWN_ROUTE']);
  });

  it('reads a Slack form on the route the host declares only: a signed event replayed with a form Content-Type on `commands` is refused', () => {
    const { webhooks } = rig();
    const body = dm('&command=/x&');
    expect(webhooks.receive(call('slack', TEAM, 'commands', body, slackSigned(body, undefined, SIGNING, 'application/x-www-form-urlencoded')))).toBe(REFUSED);
  });

  it('e-mail: a mail signed by the relay is handed over; another key, a stale timestamp or an unsigned body are refused unread', async () => {
    const { webhooks, dispatched, email, traces } = rig();
    const parse = jest.spyOn(email, 'parseUpdate');
    const mail = JSON.stringify({ messageId: '<m1@x.example>', from: 'alice@x.example', text: 'Bonjour', authentication: { dmarc: 'pass' } });
    expect(webhooks.receive(call('email', 'mail', undefined, mail, mailSigned(mail, undefined, randomBytes(32).toString('hex'))))).toBe(REFUSED);
    expect(webhooks.receive(call('email', 'mail', undefined, mail, mailSigned(mail, Math.floor(Date.now() / 1000) - 3600)))).toBe(REFUSED);
    expect(webhooks.receive(call('email', 'mail', undefined, mail, { 'content-type': 'application/json' }))).toBe(REFUSED);
    expect(parse).not.toHaveBeenCalled();
    // The stale call carried a VALID signature over its own timestamp: refused by the replay window, not by the signature.
    expect(traces.filter((trace) => trace.check === 'conversation.channel.email.refused').map((trace) => trace.fields.code)).toEqual(['BAD_SIGNATURE', 'STALE_TIMESTAMP', 'MISSING_SIGNATURE']);
    expect(webhooks.receive(call('email', 'mail', 'mail', mail, mailSigned(mail))).status).toBe(200);
    await webhooks.idle();
    expect(dispatched).toEqual([expect.objectContaining({ type: 'inbound', instance: 'mail' })]);
  });

  it('answers 503 (the sender retries) when an instance\'s queue is full, nothing queued', async () => {
    const { webhooks, dispatched } = rig(1);
    const first = dm('one', 'Ev1');
    const second = dm('two', 'Ev2');
    expect(webhooks.receive(call('slack', TEAM, 'events', first, slackSigned(first))).status).toBe(200);
    expect(webhooks.receive(call('slack', TEAM, 'events', second, slackSigned(second)))).toBe(BUSY);
    await webhooks.idle();
    expect(dispatched).toHaveLength(1);
  });

  it('a dispatch that throws does not poison the instance\'s queue: the later updates are still handed over, the queue empties (violation DISPATCH_FAILED)', async () => {
    const { webhooks, dispatched, router, traces } = rig(2);
    const real = router.dispatch.bind(router);
    jest.spyOn(router, 'dispatch').mockImplementationOnce(async () => {
      throw new Error('boom');
    }).mockImplementation(real);
    for (const [text, id] of [['one', 'Ev1'], ['two', 'Ev2']]) {
      const body = dm(text, id);
      expect(webhooks.receive(call('slack', TEAM, 'events', body, slackSigned(body))).status).toBe(200);
    }
    await webhooks.idle();
    expect(dispatched).toHaveLength(1);
    expect(traces).toContainEqual({ check: 'conversation.channel.slack.inbound', outcome: 'violation', fields: { code: 'DISPATCH_FAILED', instance: TEAM } });
    for (const [text, id] of [['three', 'Ev3'], ['four', 'Ev4']]) {
      const body = dm(text, id);
      expect(webhooks.receive(call('slack', TEAM, 'events', body, slackSigned(body))).status).toBe(200);
    }
    await webhooks.idle();
    expect(dispatched).toHaveLength(3);
  });
});
