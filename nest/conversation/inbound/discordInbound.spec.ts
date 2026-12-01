/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Discord through the webhook entry (lot C9.3, RB3 a): the connector's fixtures replayed through the module, a REAL `DiscordConnector` with a key pair
// made at run time; the Ed25519 signature checked on the raw bytes BEFORE anything is read, the timestamp only after; the `PING` answered `PONG`; the
// interaction answered AT ONCE (Discord's 3 s) in the sender's language through the instance's `answer` hook, the update handed over afterwards.
import { beforeAll, describe, expect, it, jest } from '@jest/globals';
import { maskKnownSecrets, type Connector, type IngestedUpdate } from '../core/connectors/core/cjs';
import { DiscordConnector } from '../core/connectors/discord/cjs';
import { ConversationKeyService } from '../host/ConversationKeyService';
import type { ConversationLog, ConversationTraceOutcome } from '../ports';
import { useTestKeyEnv } from '../testing/conversationHarness';
import { DISCORD_APP, DISCORD_FIXTURES, discordHeaders, discordKeys, fakeDiscordToken, type DiscordKeys } from '../testing/discordInteractions.testkit';
import { discordAnswerOf, discordNoticesOf, noticesFor } from './discordAnswers';
import type { InboundInstance, InboundInstances } from './InboundInstances';
import { resolveInboundOptions } from './inboundOptions';
import type { InboundUpdateContext, InboundUpdateRouter } from './InboundUpdateRouter';
import { InboundWebhooks, REFUSED } from './InboundWebhooks';

const words = { translate: async (key: string, lang: string) => `${lang} ${key}` };

interface Rig {
  webhooks: InboundWebhooks;
  connector: DiscordConnector;
  traces: Array<{ check: string; outcome: ConversationTraceOutcome; fields: Record<string, unknown> }>;
  dispatched: IngestedUpdate[];
  release: () => void;
}

async function rig(keys: DiscordKeys, options: { hold?: boolean; lang?: string; answer?: InboundInstance['answer'] } = {}): Promise<Rig> {
  const traces: Rig['traces'] = [];
  const log: ConversationLog = { trace: (check, outcome, fields = {}) => void traces.push({ check, outcome, fields }) };
  const connector = new DiscordConnector({ token: fakeDiscordToken(), publicKey: keys.publicKeyHex, applicationId: DISCORD_APP, http: { request: async () => ({ status: 200, body: '{}', headers: {} }) }, redactor: maskKnownSecrets });
  const running: InboundInstance = { channel: 'discord', instance: DISCORD_APP, connector, label: 'Hub bot', address: null, answer: options.answer ?? discordAnswerOf(await discordNoticesOf(words), options.lang) };
  const instances = { get: (channel: string, instance: string) => (channel === 'discord' && instance === DISCORD_APP ? running : undefined) } as unknown as InboundInstances;
  const dispatched: IngestedUpdate[] = [];
  let release: () => void = () => undefined;
  const gate = options.hold ? new Promise<void>((resolve) => (release = resolve)) : Promise.resolve();
  const router = {
    contextFor: (channel: string, from: Connector, route: string, now: number) => ({ channel, instance: from.instance, connector: from, route, now }) as unknown as InboundUpdateContext,
    dispatch: async (update: IngestedUpdate) => {
      await gate;
      dispatched.push(update);
      return 'handled' as const;
    },
  } as unknown as InboundUpdateRouter;
  return { webhooks: new InboundWebhooks(instances, router, new ConversationKeyService(), resolveInboundOptions(), log), connector, traces, dispatched, release };
}

const call = (body: string, headers: Record<string, string>, extra: { instance?: string; route?: string; parsedBody?: unknown; method?: string } = {}) => ({
  channel: 'discord',
  instance: extra.instance ?? DISCORD_APP,
  ...(extra.route === undefined ? {} : { route: extra.route }),
  method: extra.method ?? 'POST',
  headers,
  rawBody: Buffer.from(body),
  parsedBody: extra.parsedBody,
});

const jsonOf = (answer: { body: string }) => JSON.parse(answer.body) as { type: number; data?: { content: string; flags: number; allowed_mentions: unknown } };
const refusedCodes = (traces: Rig['traces']) => traces.filter((trace) => trace.check === 'conversation.channel.discord.refused').map((trace) => trace.fields.code);

describe('Discord through the webhook entry (lot C9.3)', () => {
  let keys: DiscordKeys;
  beforeAll(() => {
    useTestKeyEnv();
    keys = discordKeys();
  });

  it('answers the signed PING with PONG (200, JSON) at once; nothing is handed over', async () => {
    const { webhooks, dispatched } = await rig(keys);
    const body = JSON.stringify(DISCORD_FIXTURES.ping());
    expect(webhooks.receive(call(body, discordHeaders(keys, body)))).toEqual({ status: 200, contentType: 'application/json', body: '{"type":1}' });
    // The single route may be named too (`/interactions`); any other is the uniform refusal.
    expect(webhooks.receive(call(body, discordHeaders(keys, body), { route: 'interactions' })).status).toBe(200);
    expect(webhooks.receive(call(body, discordHeaders(keys, body), { route: 'events' }))).toBe(REFUSED);
    await webhooks.idle();
    expect(dispatched).toHaveLength(0);
  });

  it('a command typed in a direct message: an ephemeral « received » in the sender\'s language at once, handed over only afterwards (the 3 s path)', async () => {
    const { webhooks, dispatched, release } = await rig(keys, { hold: true });
    const body = JSON.stringify(DISCORD_FIXTURES.commandDm());
    const answer = webhooks.receive(call(body, discordHeaders(keys, body)));
    expect(answer.status).toBe(200);
    expect(answer.contentType).toBe('application/json');
    expect(jsonOf(answer)).toEqual({ type: 4, data: { content: 'fr conversation\\_discord\\_received', flags: 64, allowed_mentions: { parse: [] } } });
    // The answer left while the handler still waits: nothing was handed over yet.
    expect(dispatched).toHaveLength(0);
    release();
    await webhooks.idle();
    expect(dispatched).toEqual([expect.objectContaining({ type: 'inbound', instance: DISCORD_APP, inbound: expect.objectContaining({ input: { type: 'command', name: 'vx', args: ['link', 'ABC-123'] } }) })]);
  });

  it('RB3 C9.3 L2: an answer hook that throws still gets the default answer (never a 500), the update is queued once, the failure is traced without the call', async () => {
    const { webhooks, dispatched, traces } = await rig(keys, { answer: () => { throw new Error('boom: secret detail'); } });
    const body = JSON.stringify(DISCORD_FIXTURES.commandDm());
    const answer = webhooks.receive(call(body, discordHeaders(keys, body)));
    expect(answer.status).toBe(200);
    expect(answer).not.toBe(REFUSED);
    await webhooks.idle();
    expect(dispatched).toHaveLength(1);
    const failed = traces.filter((trace) => trace.fields.code === 'ANSWER_HOOK_FAILED');
    expect(failed).toEqual([{ check: 'conversation.channel.discord.inbound', outcome: 'violation', fields: { code: 'ANSWER_HOOK_FAILED', instance: DISCORD_APP } }]);
    expect(JSON.stringify(traces)).not.toContain('secret detail');
  });

  it('a press: {"type":6} (the message stays); a command typed in a server or an autocompletion: the ephemeral refusal, never handed over', async () => {
    const { webhooks, dispatched, traces } = await rig(keys, { lang: 'fr' });
    const press = JSON.stringify(DISCORD_FIXTURES.press());
    expect(webhooks.receive(call(press, discordHeaders(keys, press)))).toEqual({ status: 200, contentType: 'application/json', body: '{"type":6}' });
    const guild = JSON.stringify(DISCORD_FIXTURES.commandGuild());
    // An ignored interaction carries no `locale`: the instance's language (`lang`), here French.
    expect(jsonOf(webhooks.receive(call(guild, discordHeaders(keys, guild)))).data?.content).toBe('fr conversation\\_discord\\_refused');
    const auto = JSON.stringify(DISCORD_FIXTURES.autocomplete());
    expect(webhooks.receive(call(auto, discordHeaders(keys, auto))).status).toBe(200);
    await webhooks.idle();
    expect(dispatched.map((update) => update.type)).toEqual(['press']);
    expect(traces.filter((trace) => trace.check === 'conversation.channel.discord.inbound').map((trace) => trace.fields.code)).toEqual(['IGNORED_NOT_DIRECT', 'IGNORED_UNSUPPORTED_INTERACTION']);
  });

  it('verifies the signature BEFORE anything is read, the timestamp only after: another key, no headers, an altered body, a stale stamp — refused unread', async () => {
    const { webhooks, dispatched, connector, traces } = await rig(keys);
    const parse = jest.spyOn(connector, 'parseUpdate');
    const body = JSON.stringify(DISCORD_FIXTURES.commandDm());
    const stale = Math.floor(Date.now() / 1000) - 600;
    const answers = [
      webhooks.receive(call(body, discordHeaders(discordKeys(), body))),
      webhooks.receive(call(body, { 'content-type': 'application/json' })),
      webhooks.receive(call(`${body} `, discordHeaders(keys, body))),
      // A stale stamp with a VALID signature over it: refused by the replay window, after the signature.
      webhooks.receive(call(body, discordHeaders(keys, body, stale))),
      // A stale stamp signed by another key: the signature decides first (BAD_SIGNATURE, never STALE_TIMESTAMP).
      webhooks.receive(call(body, discordHeaders(discordKeys(), body, stale))),
      // Not even JSON, signed by a stranger: never decoded.
      webhooks.receive(call('{oops', discordHeaders(discordKeys(), '{oops'))),
      webhooks.receive(call(body, discordHeaders(keys, body), { method: 'GET' })),
    ];
    for (const answer of answers) expect(answer).toBe(REFUSED);
    expect(parse).not.toHaveBeenCalled();
    await webhooks.idle();
    expect(dispatched).toHaveLength(0);
    expect(refusedCodes(traces)).toEqual(['BAD_SIGNATURE', 'MISSING_SIGNATURE', 'BAD_SIGNATURE', 'STALE_TIMESTAMP', 'BAD_SIGNATURE', 'BAD_SIGNATURE', 'BAD_METHOD']);
    expect(JSON.stringify(traces)).not.toContain(body);
  });

  it('a body some parser already read is a violation (READ_BEFORE_VERIFIED), the connector never asked; another application\'s id is the uniform refusal', async () => {
    const { webhooks, connector, traces } = await rig(keys);
    const verify = jest.spyOn(connector, 'verifyWebhook');
    const body = JSON.stringify(DISCORD_FIXTURES.commandDm());
    expect(webhooks.receive(call(body, discordHeaders(keys, body), { parsedBody: JSON.parse(body) }))).toBe(REFUSED);
    expect(verify).not.toHaveBeenCalled();
    expect(traces).toContainEqual({ check: 'conversation.channel.discord.refused', outcome: 'violation', fields: { code: 'READ_BEFORE_VERIFIED' } });
    expect(webhooks.receive(call(body, discordHeaders(keys, body), { instance: '100000000000000099' }))).toBe(REFUSED);
    expect(webhooks.receive(call(body, discordHeaders(keys, body), { instance: '../etc' }))).toBe(REFUSED);
    expect(refusedCodes(traces).slice(-2)).toEqual(['UNKNOWN_INSTANCE', 'UNKNOWN_INSTANCE']);
  });

  it('an interaction of another application, signed with this key, is ignored (OTHER_APP): the ephemeral refusal, nothing handed over', async () => {
    const { webhooks, dispatched, traces } = await rig(keys);
    const body = JSON.stringify({ ...DISCORD_FIXTURES.commandDm(), application_id: '100000000000000098' });
    expect(jsonOf(webhooks.receive(call(body, discordHeaders(keys, body)))).data?.content).toBe('en conversation\\_discord\\_refused');
    await webhooks.idle();
    expect(dispatched).toHaveLength(0);
    expect(traces.at(-1)).toMatchObject({ check: 'conversation.channel.discord.inbound', fields: { code: 'IGNORED_OTHER_APP' } });
  });

  it('the notices: the primary subtag of the interaction\'s locale, else the instance\'s language, else English; a missing translation shows its key', async () => {
    const notices = await discordNoticesOf(words);
    expect(noticesFor(notices, 'fr').received).toBe('fr conversation\\_discord\\_received');
    expect(noticesFor(notices, 'en-GB').received).toBe('en conversation\\_discord\\_received');
    expect(noticesFor(notices, 'de', 'fr').refused).toBe('fr conversation\\_discord\\_refused');
    expect(noticesFor(notices, undefined, 'xx').refused).toBe('en conversation\\_discord\\_refused');
    expect((await discordNoticesOf(undefined)).en.received).toBe('conversation\\_discord\\_received');
    await expect(discordNoticesOf({ translate: async () => '   ' })).rejects.toThrow('must not be blank');
  });
});
