/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// WhatsApp through the webhook entry (lot C9.5): a REAL `WhatsAppConnector` with secrets made at run time. The unsigned `GET` handshake answers only for the exact
// verify token (the connector compares in constant time), only for a channel that declares handshakes, at most `handshakePerMinute` times per instance, with
// the uniform refusal otherwise; the signed `POST` is verified on the RAW bytes BEFORE anything is read, a message older than the connector's window refused after;
// a replayed body gives the same update reference; no phone number is ever in a trace or a reference.
import { beforeAll, describe, expect, it, jest } from '@jest/globals';
import { maskKnownSecrets, type Connector, type IngestedUpdate } from '../core/connectors/core/cjs';
import { SlackConnector } from '../core/connectors/slack/cjs';
import { messageRawId, WhatsAppConnector } from '../core/connectors/whatsapp/cjs';
import { ConversationKeyService } from '../host/ConversationKeyService';
import type { ConversationLog, ConversationTraceOutcome } from '../ports';
import { useTestKeyEnv } from '../testing/conversationHarness';
import { WA_NUMBER_ID, WA_OTHER, WA_PERSON, WA_SECRETS, waHandshakeQuery, waLeaksNumber, waNotification, waSignedHeaders, waText, waWamid } from '../testing/whatsappWebhooks.testkit';
import { acceptsMethod, HANDSHAKE_CHANNELS, INBOUND_CHANNELS, INBOUND_ROUTES, isInstanceOf, routeOf } from './inboundConstants';
import type { InboundInstance, InboundInstances } from './InboundInstances';
import { INBOUND_DEFAULTS, resolveInboundOptions } from './inboundOptions';
import type { InboundUpdateContext, InboundUpdateRouter } from './InboundUpdateRouter';
import { InboundWebhooks, REFUSED } from './InboundWebhooks';
import { WhatsAppWindows } from './whatsappWindows';

interface Rig {
  webhooks: InboundWebhooks;
  connector: WhatsAppConnector;
  keys: ConversationKeyService;
  traces: Array<{ check: string; outcome: ConversationTraceOutcome; fields: Record<string, unknown> }>;
  dispatched: IngestedUpdate[];
}

function rig(options: { handshakePerMinute?: number } = {}): Rig {
  const keys = new ConversationKeyService();
  const traces: Rig['traces'] = [];
  const log: ConversationLog = { trace: (check, outcome, fields = {}) => void traces.push({ check, outcome, fields }) };
  const http = { request: async () => ({ status: 200, body: '{}', headers: {} }) };
  const connector = new WhatsAppConnector({ ...WA_SECRETS, phoneNumberId: WA_NUMBER_ID, apiVersion: 'v99.0', http, window: new WhatsAppWindows(keys).portFor(WA_NUMBER_ID), redactor: maskKnownSecrets });
  const slack = new SlackConnector({ token: ['xoxb', 'FAKE', 'wa', 'EXAMPLE'].join('-'), signingSecret: 'a'.repeat(32), teamId: 'T0TEST01', http, redactor: maskKnownSecrets });
  const running: Record<string, InboundInstance> = {
    [`whatsapp:${WA_NUMBER_ID}`]: { channel: 'whatsapp', instance: WA_NUMBER_ID, connector, label: null, address: '+15550000099' },
    'slack:T0TEST01': { channel: 'slack', instance: 'T0TEST01', connector: slack, label: null, address: null },
  };
  const instances = { get: (channel: string, instance: string) => running[`${channel}:${instance}`] } as unknown as InboundInstances;
  const dispatched: IngestedUpdate[] = [];
  const router = {
    contextFor: (channel: string, from: Connector, route: string, now: number) => ({ channel, instance: from.instance, connector: from, route, now }) as unknown as InboundUpdateContext,
    dispatch: async (update: IngestedUpdate) => {
      dispatched.push(update);
      return 'handled' as const;
    },
  } as unknown as InboundUpdateRouter;
  const runtime = { ...resolveInboundOptions(), ...(options.handshakePerMinute === undefined ? {} : { handshakePerMinute: options.handshakePerMinute }) };
  return { webhooks: new InboundWebhooks(instances, router, keys, runtime, log), connector, keys, traces, dispatched };
}

const post = (body: string, headers: Record<string, string>, extra: { instance?: string; route?: string; parsedBody?: unknown; method?: string; query?: Record<string, string> } = {}) => ({
  channel: 'whatsapp',
  instance: extra.instance ?? WA_NUMBER_ID,
  ...(extra.route === undefined ? {} : { route: extra.route }),
  method: extra.method ?? 'POST',
  headers,
  rawBody: Buffer.from(body),
  parsedBody: extra.parsedBody,
  ...(extra.query === undefined ? {} : { query: extra.query }),
});

const verify = (query: Record<string, string>, extra: { instance?: string; channel?: string; method?: string; parsedBody?: unknown } = {}) => ({
  channel: extra.channel ?? 'whatsapp',
  instance: extra.instance ?? WA_NUMBER_ID,
  method: extra.method ?? 'GET',
  headers: {},
  rawBody: new Uint8Array(0),
  parsedBody: extra.parsedBody,
  query,
});

const refusedCodes = (traces: Rig['traces'], channel = 'whatsapp') => traces.filter((trace) => trace.check === `conversation.channel.${channel}.refused`).map((trace) => trace.fields.code);

describe('WhatsApp — the channel in the constants', () => {
  it('is a webhook channel with ONE route (`webhook`, the callback URL), digits for an instance, and the only one that takes a GET handshake', () => {
    expect(INBOUND_CHANNELS).toContain('whatsapp');
    expect(INBOUND_ROUTES.whatsapp).toEqual(['webhook']);
    expect(routeOf('whatsapp', undefined)).toBe('webhook');
    expect(routeOf('whatsapp', 'webhook')).toBe('webhook');
    expect(routeOf('whatsapp', 'events')).toBeNull();
    for (const good of ['12345', WA_NUMBER_ID, '1'.repeat(20)]) expect(isInstanceOf('whatsapp', good)).toBe(true);
    for (const bad of ['1234', '1'.repeat(21), '123abc', '+15550000099', '15 5', '', '../etc']) expect(isInstanceOf('whatsapp', bad)).toBe(false);
    expect([...HANDSHAKE_CHANNELS]).toEqual(['whatsapp']);
    expect(acceptsMethod('whatsapp', 'GET')).toBe(true);
    expect(acceptsMethod('whatsapp', 'POST')).toBe(true);
    for (const channel of ['slack', 'discord', 'email', 'matrix'] as const) {
      expect(acceptsMethod(channel, 'GET')).toBe(false);
      expect(acceptsMethod(channel, 'POST')).toBe(true);
    }
    for (const method of ['PUT', 'DELETE', 'HEAD', 'PATCH', 'OPTIONS', 'get', '']) expect(acceptsMethod('whatsapp', method)).toBe(false);
  });
});

describe('WhatsApp — the GET handshake', () => {
  beforeAll(() => useTestKeyEnv());

  it('answers the exact verify token with the challenge as text/plain (200), nothing handed over, the success traced without a value', () => {
    const { webhooks, dispatched, traces } = rig();
    expect(webhooks.receive(verify(waHandshakeQuery()))).toEqual({ status: 200, contentType: 'text/plain', body: '1158201444' });
    expect(webhooks.receive(verify(waHandshakeQuery(), {}), 1)).toMatchObject({ status: 200 });
    expect(dispatched).toHaveLength(0);
    expect(traces.filter((trace) => trace.fields.code === 'HANDSHAKE')).toEqual([
      { check: 'conversation.channel.whatsapp.inbound', outcome: 'ok', fields: { code: 'HANDSHAKE', instance: WA_NUMBER_ID } },
      { check: 'conversation.channel.whatsapp.inbound', outcome: 'ok', fields: { code: 'HANDSHAKE', instance: WA_NUMBER_ID } },
    ]);
    expect(JSON.stringify(traces)).not.toContain(WA_SECRETS.verifyToken);
    expect(JSON.stringify(traces)).not.toContain('1158201444');
  });

  it('refuses every other token, mode or challenge with the uniform refusal and never echoes the challenge (the connector compares in constant time)', () => {
    const { webhooks, traces } = rig();
    const token = WA_SECRETS.verifyToken;
    const cases: Array<[string, Record<string, string>]> = [
      ['a wrong token', waHandshakeQuery('FAKE_verify_token_00000000000')],
      ['a truncated token', waHandshakeQuery(token.slice(0, -1))],
      ['an extended token', waHandshakeQuery(`${token}x`)],
      ['the app secret in its place', waHandshakeQuery(WA_SECRETS.appSecret)],
      ['another mode', waHandshakeQuery(token, { 'hub.mode': 'unsubscribe' })],
      ['a malformed challenge', waHandshakeQuery(token, { 'hub.challenge': '<script>alert(1)</script>' })],
      ['no token', { 'hub.mode': 'subscribe', 'hub.challenge': '1158201444' }],
      ['no query at all', {}],
    ];
    for (const [name, query] of cases) {
      const answer = webhooks.receive(verify(query));
      expect(answer).toBe(REFUSED);
      expect(answer.body).not.toContain('1158201444');
      expect(name).toBeTruthy();
    }
    expect(refusedCodes(traces)).toEqual(['BAD_SIGNATURE', 'BAD_SIGNATURE', 'BAD_SIGNATURE', 'BAD_SIGNATURE', 'BAD_SIGNATURE', 'NOT_JSON', 'MISSING_SIGNATURE', 'MISSING_SIGNATURE']);
    expect(JSON.stringify(traces)).not.toContain(token);
  });

  it('gives the same refusal for an unknown instance, an unknown route and another channel\'s name as for a wrong token', () => {
    const { webhooks, traces } = rig();
    expect(webhooks.receive(verify(waHandshakeQuery(), { instance: '100000000000099' }))).toBe(REFUSED);
    expect(webhooks.receive({ ...verify(waHandshakeQuery()), route: 'events' })).toBe(REFUSED);
    expect(webhooks.receive(verify(waHandshakeQuery(), { instance: '../etc' }))).toBe(REFUSED);
    expect(webhooks.receive({ ...verify(waHandshakeQuery()), route: 'webhook' }).status).toBe(200);
    expect(refusedCodes(traces)).toEqual(['UNKNOWN_INSTANCE', 'UNKNOWN_ROUTE', 'UNKNOWN_INSTANCE']);
  });

  it('is a GET for a handshake channel only: a GET to Slack, any other method on WhatsApp, a handshake body some parser read — refused unread', () => {
    const { webhooks, connector, traces } = rig();
    const check = jest.spyOn(connector, 'verifyWebhook');
    expect(webhooks.receive({ ...verify(waHandshakeQuery(), { channel: 'slack', instance: 'T0TEST01' }), route: 'events' })).toBe(REFUSED);
    for (const method of ['PUT', 'DELETE', 'HEAD', 'PATCH']) expect(webhooks.receive(verify(waHandshakeQuery(), { method }))).toBe(REFUSED);
    expect(check).not.toHaveBeenCalled();
    expect(refusedCodes(traces, 'slack')).toEqual(['BAD_METHOD']);
    expect(refusedCodes(traces)).toEqual(['BAD_METHOD', 'BAD_METHOD', 'BAD_METHOD', 'BAD_METHOD']);
    expect(webhooks.receive(verify(waHandshakeQuery(), { parsedBody: { 'hub.mode': 'subscribe' } }))).toBe(REFUSED);
    expect(check).not.toHaveBeenCalled();
    expect(traces).toContainEqual({ check: 'conversation.channel.whatsapp.refused', outcome: 'violation', fields: { code: 'READ_BEFORE_VERIFIED' } });
  });

  it('a GET that carries a body is refused at INFO level (BODY_ON_HANDSHAKE), never a violation, the connector unasked; a POST whose body some parser read is still the violation', () => {
    const { webhooks, connector, traces } = rig();
    const check = jest.spyOn(connector, 'verifyWebhook');
    expect(webhooks.receive({ ...verify(waHandshakeQuery()), bodyOnHandshake: true })).toBe(REFUSED);
    expect(check).not.toHaveBeenCalled();
    expect(traces).toEqual([{ check: 'conversation.channel.whatsapp.refused', outcome: 'info', fields: { code: 'BODY_ON_HANDSHAKE', instance: WA_NUMBER_ID } }]);
    const body = JSON.stringify(waNotification([waText(1, 'Hello hub')]));
    expect(webhooks.receive(post(body, waSignedHeaders(body), { parsedBody: JSON.parse(body) }))).toBe(REFUSED);
    expect(traces).toContainEqual({ check: 'conversation.channel.whatsapp.refused', outcome: 'violation', fields: { code: 'READ_BEFORE_VERIFIED' } });
    expect(traces.filter((trace) => trace.outcome === 'violation')).toHaveLength(1);
  });

  it('is limited PER INSTANCE (whoever calls): beyond the minute\'s budget even the right token is refused unchecked; the next minute it answers again', () => {
    const { webhooks, connector, traces } = rig({ handshakePerMinute: 3 });
    expect(INBOUND_DEFAULTS.handshakePerMinute).toBe(30);
    const check = jest.spyOn(connector, 'verifyWebhook');
    const t0 = 1_000_000;
    for (let i = 0; i < 3; i += 1) expect(webhooks.receive(verify(waHandshakeQuery('FAKE_guess_token_0000000000')), t0 + i)).toBe(REFUSED);
    expect(check).toHaveBeenCalledTimes(3);
    expect(webhooks.receive(verify(waHandshakeQuery()), t0 + 10)).toBe(REFUSED);
    expect(check).toHaveBeenCalledTimes(3);
    expect(refusedCodes(traces)).toEqual(['BAD_SIGNATURE', 'BAD_SIGNATURE', 'BAD_SIGNATURE', 'THROTTLED']);
    expect(webhooks.receive(verify(waHandshakeQuery()), t0 + 61_000).status).toBe(200);
    // The unknown instance never takes a slot (the map holds the configured instances only).
    for (let i = 0; i < 10; i += 1) webhooks.receive(verify(waHandshakeQuery(), { instance: `10000000000${i}000` }), t0 + 62_000);
    expect(webhooks.receive(verify(waHandshakeQuery()), t0 + 62_000).status).toBe(200);
  });
});

describe('WhatsApp — the signed POST', () => {
  beforeAll(() => useTestKeyEnv());

  it('verifies the signature on the raw bytes, answers an empty 200 at once, then hands the message over: the sender a keyed reference, the reply\'s target the person', async () => {
    const { webhooks, dispatched, keys, traces } = rig();
    const reply = waWamid(90, '15550000099');
    const body = JSON.stringify(waNotification([waText(1, 'Hello hub'), waText(2, 'Yes, go ahead', { replyTo: reply })]));
    expect(webhooks.receive(post(body, waSignedHeaders(body)))).toEqual({ status: 200, contentType: 'text/plain', body: '' });
    await webhooks.idle();
    const refOf = keys.refHasher().forChannel('whatsapp');
    expect(dispatched).toHaveLength(2);
    expect(dispatched[0]).toMatchObject({ type: 'inbound', instance: WA_NUMBER_ID, reply: { address: WA_PERSON }, inbound: { channel: 'whatsapp', input: { type: 'text', text: 'Hello hub' } } });
    const sender = dispatched[0].type === 'inbound' ? dispatched[0].inbound.sender.ref : '';
    expect(sender).toBe(refOf(`usr:${WA_NUMBER_ID}:${WA_PERSON}`));
    expect(sender).not.toContain(WA_PERSON);
    // A reply names the message it answers by the keyed reference of the module's rule (`WHATSAPP_PRESS_RULE`): the same hash of `messageRawId(<wamid>)`.
    expect(dispatched[1].type === 'inbound' ? dispatched[1].replyToRef : undefined).toBe(refOf(messageRawId(reply)));
    expect(dispatched[0].type === 'inbound' ? dispatched[0].replyToRef : 'x').toBeUndefined();
    for (const update of dispatched) expect(update.type === 'inbound' ? update.inbound.updateRef : '').not.toMatch(new RegExp(WA_PERSON));
    expect(waLeaksNumber(JSON.stringify(traces))).toBe(false);
  });

  it('refuses a bad signature, a tampered body, no header, another secret, sha1 and upper case unread: the same refusal, the parser never runs', async () => {
    const { webhooks, dispatched, connector, traces } = rig();
    const parse = jest.spyOn(connector, 'parseUpdate');
    const body = JSON.stringify(waNotification([waText(3, 'forged')]));
    const good = waSignedHeaders(body);
    const sig = good['x-hub-signature-256'];
    const answers = [
      webhooks.receive(post(body, waSignedHeaders(body, 'FAKE_other_secret_0123456789'))),
      webhooks.receive(post(`${body} `, good)),
      webhooks.receive(post(body, { 'content-type': 'application/json' })),
      webhooks.receive(post(body, { ...good, 'x-hub-signature-256': sig.replace('sha256=', 'sha1=') })),
      webhooks.receive(post(body, { ...good, 'x-hub-signature-256': sig.toUpperCase() })),
      webhooks.receive(post(body, { ...good, 'x-hub-signature-256': '' })),
      // Not even JSON, signed by a stranger: never decoded.
      webhooks.receive(post('{oops', waSignedHeaders('{oops', 'FAKE_other_secret_0123456789'))),
    ];
    for (const answer of answers) expect(answer).toBe(REFUSED);
    expect(parse).not.toHaveBeenCalled();
    await webhooks.idle();
    expect(dispatched).toHaveLength(0);
    expect(refusedCodes(traces)).toEqual(['BAD_SIGNATURE', 'BAD_SIGNATURE', 'MISSING_SIGNATURE', 'BAD_SIGNATURE', 'BAD_SIGNATURE', 'MISSING_SIGNATURE', 'BAD_SIGNATURE']);
    expect(JSON.stringify(traces)).not.toContain(body);
    expect(JSON.stringify(traces)).not.toContain(sig);
  });

  it('a validly signed body that is not JSON is refused after the signature (NOT_JSON); a query that claims a handshake changes nothing for a POST', async () => {
    const { webhooks, dispatched, traces } = rig();
    expect(webhooks.receive(post('{oops', waSignedHeaders('{oops')))).toBe(REFUSED);
    const body = JSON.stringify(waNotification([waText(4, 'with a query')]));
    // A POST never takes the query to the connector (it is not even handed over): signed, it is an ordinary notification.
    expect(webhooks.receive(post(body, waSignedHeaders(body), { query: waHandshakeQuery() }))).toEqual({ status: 200, contentType: 'text/plain', body: '' });
    await webhooks.idle();
    expect(dispatched).toHaveLength(1);
    expect(refusedCodes(traces)).toEqual(['NOT_JSON']);
    // Unsigned, the same POST with the right query is still refused: the query never stands for a signature.
    expect(webhooks.receive(post(body, { 'content-type': 'application/json' }, { query: waHandshakeQuery() }))).toBe(REFUSED);
  });

  it('a body some parser already read is the violation READ_BEFORE_VERIFIED, the connector never asked; an unknown instance or route is the same refusal', () => {
    const { webhooks, connector, traces } = rig();
    const verifyWebhook = jest.spyOn(connector, 'verifyWebhook');
    const body = JSON.stringify(waNotification([waText(5, 'read early')]));
    expect(webhooks.receive(post(body, waSignedHeaders(body), { parsedBody: JSON.parse(body) }))).toBe(REFUSED);
    expect(verifyWebhook).not.toHaveBeenCalled();
    expect(traces).toContainEqual({ check: 'conversation.channel.whatsapp.refused', outcome: 'violation', fields: { code: 'READ_BEFORE_VERIFIED' } });
    expect(webhooks.receive(post(body, waSignedHeaders(body), { instance: '100000000000099' }))).toBe(REFUSED);
    expect(webhooks.receive(post(body, waSignedHeaders(body), { route: 'events' }))).toBe(REFUSED);
    expect(refusedCodes(traces).slice(-2)).toEqual(['UNKNOWN_INSTANCE', 'UNKNOWN_ROUTE']);
  });

  it('a signed notification of ANOTHER business number is ignored (OTHER_NUMBER), a stale message and a status are ignored: nothing handed over', async () => {
    const { webhooks, dispatched, traces } = rig();
    const other = JSON.stringify(waNotification([waText(6, 'for another number')], '100000000000042'));
    expect(webhooks.receive(post(other, waSignedHeaders(other))).status).toBe(200);
    const stale = JSON.stringify(waNotification([waText(7, 'three days old', { agoSeconds: 3 * 86_400 })]));
    expect(webhooks.receive(post(stale, waSignedHeaders(stale))).status).toBe(200);
    const status = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: '2', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: WA_NUMBER_ID, display_phone_number: '15550000099' }, statuses: [{ id: waWamid(8), status: 'delivered', timestamp: String(Math.floor(Date.now() / 1000)), recipient_id: WA_PERSON }] } }] }] });
    expect(webhooks.receive(post(status, waSignedHeaders(status))).status).toBe(200);
    await webhooks.idle();
    expect(dispatched).toHaveLength(0);
    expect(traces.filter((trace) => trace.check === 'conversation.channel.whatsapp.inbound').map((trace) => trace.fields.code)).toEqual(['IGNORED_OTHER_NUMBER', 'IGNORED_STALE_MESSAGE', 'IGNORED_STATUS_DELIVERED']);
    expect(waLeaksNumber(JSON.stringify(traces))).toBe(false);
  });

  it('a replayed body (Meta retries, or a capture) gives the same update reference each time: the application deduplicates on it; a media message is ignored', async () => {
    const { webhooks, dispatched } = rig();
    const body = JSON.stringify(waNotification([waText(9, 'once')]));
    webhooks.receive(post(body, waSignedHeaders(body)));
    webhooks.receive(post(body, waSignedHeaders(body)));
    await webhooks.idle();
    const refs = dispatched.map((update) => (update.type === 'inbound' ? update.inbound.updateRef : ''));
    expect(refs).toHaveLength(2);
    expect(refs[0]).toBe(refs[1]);
    expect(refs[0]).toMatch(/^whatsapp:100000000000001:/);
    const image = JSON.stringify(waNotification([{ from: WA_OTHER, id: waWamid(10, WA_OTHER), timestamp: String(Math.floor(Date.now() / 1000)), type: 'image', image: { id: 'm1', mime_type: 'image/jpeg' } }], WA_NUMBER_ID, WA_OTHER));
    webhooks.receive(post(image, waSignedHeaders(image)));
    await webhooks.idle();
    expect(dispatched).toHaveLength(2);
  });
});
