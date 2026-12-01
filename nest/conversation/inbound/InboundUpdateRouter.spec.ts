/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The router of the webhook channels (lots C9.1, C9.2): who sent an update (DP-1: a code link of THIS instance, or for an e-mail reply the verified address
// the replied-to mail went to; never an id the update declares), the module's link-code handler first, the app's handlers isolated.
import { beforeAll, describe, expect, it } from '@jest/globals';
import { ingestWebhook, maskKnownSecrets, type Connector, type IngestedUpdate } from '../core/connectors/core/cjs';
import { DiscordConnector, userRawId } from '../core/connectors/discord/cjs';
import { mailRawId } from '../core/connectors/email/cjs';
import type { ConvChannelLinkEntity } from '../entities/ConvChannelLinkEntity';
import type { ConversationCardResolver } from '../host/ConversationCardResolver';
import type { ConversationConnectors } from '../host/ConversationConnectors';
import { ConversationKeyService } from '../host/ConversationKeyService';
import type { ConversationLinkService, RedeemInput } from '../links/ConversationLinkService';
import { LAST_SENT_WINDOW_MS, type ConversationMessageRefs, type MessageRefHit } from '../links/ConversationMessageRefs';
import type { ConversationNotifyTargets } from '../notify/ConversationNotifyTargets';
import type { ConversationDirectory, ConversationLog, ConversationTraceOutcome } from '../ports';
import { useTestKeyEnv } from '../testing/conversationHarness';
import { DISCORD_APP, DISCORD_USER, discordCommand, discordHeaders, discordKeys, fakeDiscordToken } from '../testing/discordInteractions.testkit';
import { resolveInboundOptions } from './inboundOptions';
import { InboundLinkCodeHandler, InboundUpdateRouter, type InboundUpdateHandler } from './InboundUpdateRouter';

const CODE = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCde';
const ALICE = 7;
const ALICE_MAIL = 'alice@example.test';

interface World {
  links: ConvChannelLinkEntity[];
  refs: Map<string, MessageRefHit>;
  /** `<channel>|<instance>|<userId>` → the last reference recorded for that person (`latestFor`). */
  latest: Map<string, MessageRefHit>;
  /** The recency window each `latestFor` call carried. */
  latestWindows: Array<{ now: number; maxAgeMs: number } | undefined>;
  verified: Map<number, string>;
  account: Map<number, string>;
  inactive: Set<number>;
  redeemed: RedeemInput[];
}

function build(world: World, handlerTimeoutMs = 30_000) {
  useTestKeyEnv();
  const keys = new ConversationKeyService();
  const traces: Array<{ check: string; outcome: ConversationTraceOutcome; fields: Record<string, unknown> }> = [];
  const log: ConversationLog = { trace: (check, outcome, fields = {}) => void traces.push({ check, outcome, fields }) };
  const links = {
    linkOfSender: async (channel: string, instance: string, senderRef: string) => world.links.find((link) => link.channel === channel && link.instance === instance && link.senderRef === senderRef) ?? null,
    redeem: async (input: RedeemInput) => {
      world.redeemed.push(input);
      return 'linked';
    },
  } as unknown as ConversationLinkService;
  const refs = {
    lookup: async (channel: string, instance: string, ref: string) => world.refs.get(`${channel}|${instance}|${ref}`),
    latestFor: async (channel: string, instance: string, userId: number, within?: { now: number; maxAgeMs: number }) => {
      world.latestWindows.push(within);
      return world.latest.get(`${channel}|${instance}|${userId}`);
    },
  } as unknown as ConversationMessageRefs;
  const targets = { get: async (userId: number) => (world.verified.has(userId) ? { channel: 'email', address: world.verified.get(userId), secretRef: null, verified: true } : null) } as unknown as ConversationNotifyTargets;
  const directory: ConversationDirectory = { isActive: async (userId) => !world.inactive.has(userId), isAdmin: async () => false, verifiedEmailOf: async (userId) => world.account.get(userId) ?? null };
  const router = new InboundUpdateRouter(
    new InboundLinkCodeHandler(links, log),
    links,
    refs,
    targets,
    keys,
    { codec: {} } as unknown as ConversationConnectors,
    { forChannel: () => ({ resolve: async () => undefined }) } as unknown as ConversationCardResolver,
    directory,
    { ...resolveInboundOptions(), handlerTimeoutMs },
    log,
  );
  const ref = (channel: string, raw: string) => keys.refHasher().ref(channel, raw);
  return { router, keys, traces, ref };
}

const connector = (channel: string, instance: string) => ({ channel, instance }) as unknown as Connector;

function mail(ref: string, text: string, replyToRef?: string, address = ALICE_MAIL): IngestedUpdate {
  return {
    type: 'inbound',
    instance: 'mail',
    inbound: { t: 1, channel: 'email', surface: 'email', sender: { ref, assurance: 'none' }, trust: 'untrusted', updateRef: `email:mail:${ref.slice(3, 20)}`, input: { type: 'text', text } },
    reply: { address, thread: '<m@x>' },
    ...(replyToRef === undefined ? {} : { replyToRef }),
  } as IngestedUpdate;
}

function slackText(ref: string, text: string, replyToRef?: string): IngestedUpdate {
  return {
    type: 'inbound',
    instance: 'T01',
    inbound: { t: 1, channel: 'slack', surface: 'slack', sender: { ref, assurance: 'none' }, trust: 'untrusted', updateRef: 'slack:T01:Ev1', input: { type: 'text', text } },
    reply: { address: 'D01' },
    ...(replyToRef === undefined ? {} : { replyToRef }),
  } as IngestedUpdate;
}

const empty = (): World => ({ links: [], refs: new Map(), latest: new Map(), latestWindows: [], verified: new Map(), account: new Map(), inactive: new Set(), redeemed: [] });

describe('InboundUpdateRouter — identity', () => {
  beforeAll(() => useTestKeyEnv());

  it('a code link of THIS instance is the person; the same account on another instance, or no link, is nobody', async () => {
    const world = empty();
    const { router, ref } = build(world);
    const sender = ref('slack', 'usr:T01:U01');
    world.links.push({ id: 'l1', channel: 'slack', instance: 'T01', userId: ALICE, senderRef: sender, address: 'D01' } as ConvChannelLinkEntity);
    const here = router.contextFor('slack', connector('slack', 'T01'), 'events', 1);
    expect(await here.identityOf(slackText(sender, 'hi'))).toEqual({ userId: ALICE, source: 'code', linkId: 'l1', address: 'D01' });
    expect(await router.contextFor('slack', connector('slack', 'T02'), 'events', 1).identityOf(slackText(sender, 'hi'))).toBeNull();
    expect(await here.identityOf(slackText(ref('slack', 'usr:T01:U99'), 'hi'))).toBeNull();
  });

  it('e-mail: a reply from the VERIFIED address of the person the replied-to mail went to is that person; another address, no reply, an inactive account are nobody', async () => {
    const world = empty();
    const { router, ref } = build(world);
    const replyTo = ref('email', mailRawId('<vcc.1@hub.example>'));
    world.refs.set(`email|mail|${replyTo}`, { conversationId: 'msg:c1', subject: '', userId: ALICE });
    world.verified.set(ALICE, 'Alice@Example.test');
    const context = router.contextFor('email', connector('email', 'mail'), 'mail', 1);
    expect(await context.identityOf(mail(ref('email', ALICE_MAIL), 'ok', replyTo))).toEqual({ userId: ALICE, source: 'verified', linkId: null, address: ALICE_MAIL });
    expect(await context.identityOf(mail(ref('email', 'mallory@evil.example'), 'x', replyTo, 'mallory@evil.example'))).toBeNull();
    expect(await context.identityOf(mail(ref('email', ALICE_MAIL), 'x'))).toBeNull();
    expect(await context.identityOf(mail(ref('email', ALICE_MAIL), 'x', ref('email', mailRawId('<other@x>'))))).toBeNull();
    // The account's own verified address counts when no target is set (the notifier mails it then).
    world.verified.delete(ALICE);
    world.account.set(ALICE, ALICE_MAIL);
    expect((await context.identityOf(mail(ref('email', ALICE_MAIL), 'ok', replyTo)))?.source).toBe('verified');
    world.inactive.add(ALICE);
    expect(await context.identityOf(mail(ref('email', ALICE_MAIL), 'ok', replyTo))).toBeNull();
  });

  it('never takes a verified address on Slack, and never a reply reference recorded on another instance', async () => {
    const world = empty();
    const { router, ref } = build(world);
    const replyTo = ref('email', mailRawId('<vcc.2@hub.example>'));
    world.refs.set(`email|other|${replyTo}`, { conversationId: 'msg:c1', subject: '', userId: ALICE });
    world.verified.set(ALICE, ALICE_MAIL);
    expect(await router.contextFor('email', connector('email', 'mail'), 'mail', 1).identityOf(mail(ref('email', ALICE_MAIL), 'x', replyTo))).toBeNull();
    world.refs.set(`slack|T01|${replyTo}`, { conversationId: 'msg:c1', subject: '', userId: ALICE });
    expect(await router.contextFor('slack', connector('slack', 'T01'), 'events', 1).identityOf(slackText(ref('slack', 'usr:T01:U01'), 'x', replyTo))).toBeNull();
    // Even when every reference would match the e-mail rule (a reply reference recorded for e-mail on that instance name, a sender reference equal to the
    // verified address's): a Slack update is identified by its code link only.
    world.refs.set(`email|T01|${replyTo}`, { conversationId: 'msg:c1', subject: '', userId: ALICE });
    expect(await router.contextFor('slack', connector('slack', 'T01'), 'events', 1).identityOf(slackText(ref('email', ALICE_MAIL), 'x', replyTo))).toBeNull();
  });

  it('a reply target is a message sent to THAT person through THIS instance only', async () => {
    const world = empty();
    const { router, ref } = build(world);
    const replyTo = ref('slack', 'msg:D01:1700000000.000100');
    world.refs.set(`slack|T01|${replyTo}`, { conversationId: 'msg:c1', subject: 'm1', userId: ALICE });
    const context = router.contextFor('slack', connector('slack', 'T01'), 'events', 1);
    const update = slackText(ref('slack', 'usr:T01:U01'), 'x', replyTo) as Extract<IngestedUpdate, { type: 'inbound' }>;
    expect(await context.replyTargetOf(update, ALICE)).toEqual({ conversationId: 'msg:c1', subject: 'm1', userId: ALICE });
    expect(await context.replyTargetOf(update, 8)).toBeNull();
  });
});

describe('InboundUpdateRouter — Discord (lot C9.3)', () => {
  beforeAll(() => useTestKeyEnv());

  it('`/vx link code:<code>` typed in a direct message (the connector\'s parse) is consumed: the person\'s keyed reference, her `user:<id>` address, her label', async () => {
    const world = empty();
    const { router, keys, ref } = build(world);
    const discordKeyPair = discordKeys();
    const discord = new DiscordConnector({ token: fakeDiscordToken(), publicKey: discordKeyPair.publicKeyHex, applicationId: DISCORD_APP, http: { request: async () => ({ status: 200, body: '{}', headers: {} }) } });
    const body = JSON.stringify(discordCommand({ id: '100000000000000111', sub: 'link', option: 'code', value: CODE }));
    const ingested = ingestWebhook(discord, { method: 'POST', headers: discordHeaders(discordKeyPair, body), rawBody: Buffer.from(body), endpoint: 'interactions' }, { context: { t: 1, refOf: keys.refHasher().forChannel('discord') }, redactor: maskKnownSecrets });
    expect(ingested.ok).toBe(true);
    const [update] = (ingested as { updates: IngestedUpdate[] }).updates;
    const context = router.contextFor('discord', discord, 'interactions', 1);
    expect(await router.dispatch(update, context)).toBe('handled');
    expect(world.redeemed).toEqual([expect.objectContaining({ channel: 'discord', instance: DISCORD_APP, code: CODE, senderRef: ref('discord', userRawId(DISCORD_USER)), address: `user:${DISCORD_USER}`, label: 'Ana', lang: 'fr' })]);
    expect(JSON.stringify(world.redeemed)).not.toContain(`"${DISCORD_USER}"`);
  });

  it('the last message sent to THAT person through THIS instance (a command cannot name the message it answers); none for another person', async () => {
    const world = empty();
    const { router } = build(world);
    world.latest.set(`discord|${DISCORD_APP}|${ALICE}`, { conversationId: 'msg:c9', subject: '', userId: ALICE });
    const context = router.contextFor('discord', connector('discord', DISCORD_APP), 'interactions', 1);
    expect(await context.lastSentTo(ALICE)).toEqual({ conversationId: 'msg:c9', subject: '', userId: ALICE });
    expect(await context.lastSentTo(8)).toBeNull();
    expect(await router.contextFor('discord', connector('discord', '100000000000000099'), 'interactions', 1).lastSentTo(ALICE)).toBeNull();
  });

  it('RB3 C9.3 M1: the last message counts only within 24 hours of the call (the window is handed to the store)', async () => {
    const world = empty();
    const { router } = build(world);
    await router.contextFor('discord', connector('discord', DISCORD_APP), 'interactions', 5_000_000).lastSentTo(ALICE);
    expect(world.latestWindows).toEqual([{ now: 5_000_000, maxAgeMs: 24 * 3_600_000 }]);
    expect(LAST_SENT_WINDOW_MS).toBe(86_400_000);
  });
});

describe('InboundUpdateRouter — the chain', () => {
  beforeAll(() => useTestKeyEnv());

  it('consumes a link code first (the app never sees it), with the connector\'s sender reference and the channel\'s answer address', async () => {
    const world = empty();
    const { router, ref } = build(world);
    const seen: IngestedUpdate[] = [];
    router.register({ handle: (update) => (seen.push(update), true) });
    const sender = ref('slack', 'usr:T01:U01');
    const context = router.contextFor('slack', connector('slack', 'T01'), 'events', 1);
    expect(await router.dispatch(slackText(sender, `link ${CODE}`), context)).toBe('handled');
    expect(world.redeemed).toEqual([expect.objectContaining({ channel: 'slack', instance: 'T01', code: CODE, senderRef: sender, address: 'D01' })]);
    expect(seen).toHaveLength(0);
    expect(await router.dispatch(slackText(sender, `mon code est ${CODE}`), context)).toBe('handled');
    expect(world.redeemed).toHaveLength(1);
    expect(seen).toHaveLength(1);
    // An e-mail's link keeps the address as its label (its owner recognises it), a command's arguments are read too.
    const mailContext = router.contextFor('email', connector('email', 'mail'), 'mail', 1);
    await router.dispatch(mail(ref('email', ALICE_MAIL), `${CODE}\n\n-- \nAlice`), mailContext);
    expect(world.redeemed[1]).toMatchObject({ channel: 'email', instance: 'mail', label: ALICE_MAIL, address: ALICE_MAIL });
    const command = { ...slackText(sender, ''), inbound: { ...(slackText(sender, '') as Extract<IngestedUpdate, { type: 'inbound' }>).inbound, input: { type: 'command', name: 'agenthub', args: ['link', CODE] } } } as IngestedUpdate;
    await router.dispatch(command, context);
    expect(world.redeemed).toHaveLength(3);
    // An address longer than a link holds is never linked (nothing truncated): the code is not spent.
    await router.dispatch(mail(ref('email', 'x@y'), CODE, undefined, `${'a'.repeat(60)}@example.test`), mailContext);
    expect(world.redeemed).toHaveLength(3);
  });

  it('isolates a handler that throws or overruns (violation, the next update still runs), and says when nobody handled it', async () => {
    const world = empty();
    const { router, traces, ref } = build(world, 50);
    const context = router.contextFor('slack', connector('slack', 'T01'), 'events', 1);
    const update = slackText(ref('slack', 'usr:T01:U01'), 'hello');
    expect(await router.dispatch(update, context)).toBe('unhandled');
    const throwing: InboundUpdateHandler = { handle: () => Promise.reject(new Error('boom: secret text')) };
    const remove = router.register(throwing);
    expect(await router.dispatch(update, context)).toBe('failed');
    remove();
    router.register({ handle: () => new Promise<boolean>(() => undefined) });
    expect(await router.dispatch(update, context)).toBe('failed');
    expect(traces.filter((trace) => trace.outcome === 'violation').map((trace) => trace.fields.code)).toEqual(['HANDLER_FAILED', 'HANDLER_TIMEOUT']);
    expect(JSON.stringify(traces)).not.toContain('secret text');
  });
});
