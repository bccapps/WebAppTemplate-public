/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The router of the channels' updates (lots C9.1, C9.2): who sent an update (DP-1: a code link of THIS instance, or for an e-mail reply the verified address
// the replied-to mail went to; never an id the update declares), the module's link-code handler first, the app's handlers isolated.
import { beforeAll, describe, expect, it } from '@jest/globals';
import { ingestPolled, maskKnownSecrets, type Connector, type IngestedUpdate } from '../core/connectors/core/cjs';
import { DiscordConnector, userRawId } from '../core/connectors/discord/cjs';
import { mailRawId } from '../core/connectors/email/cjs';
import type { ConvChannelLinkEntity } from '../entities/ConvChannelLinkEntity';
import type { ConversationCardResolver } from '../host/ConversationCardResolver';
import type { ConversationConnectors } from '../host/ConversationConnectors';
import { ConversationKeyService } from '../host/ConversationKeyService';
import type { ConversationLinkService, RedeemInput } from '../links/ConversationLinkService';
import type { ConversationMessageRefs, MessageRefHit, ReadByInput } from '../links/ConversationMessageRefs';
import type { ConversationNotifyTargets } from '../notify/ConversationNotifyTargets';
import type { ConversationDirectory, ConversationLog, ConversationTraceOutcome } from '../ports';
import { useTestKeyEnv } from '../testing/conversationHarness';
import {
  DISCORD_APP, DISCORD_DM, DISCORD_FRIEND, DISCORD_OTHER_SALON, DISCORD_SALON, DISCORD_USER, FakeDiscordGateway, FakeDiscordRest, FakeSalonsHost, discordAuthor, discordDm, discordPress,
  discordSalonMessage, discordSalonPress, fakeDiscordToken, type DiscordEvent,
} from '../testing/discordGateway.testkit';
import { DiscordSalons } from './DiscordSalons';
import type { InboundInstances } from './InboundInstances';
import { resolveInboundOptions } from './inboundOptions';
import { ConversationReadReceipts, type ChannelReadEvent } from './ConversationReadReceipts';
import { InboundLinkCodeHandler, InboundUpdateRouter, UNKNOWN_SALON_TRACE_MS, labelOf, type InboundIdentity, type InboundUpdateHandler } from './InboundUpdateRouter';
import { WA_NUMBER_ID, WA_OTHER, WA_PERSON } from '../testing/whatsappWebhooks.testkit';
import { SEEN_UPDATES_MAX, SEEN_UPDATES_TTL_MS, SeenUpdates } from './seenUpdates';
import { WhatsAppWindows } from './whatsappWindows';

const CODE = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCde';
const ALICE = 7;
const ALICE_MAIL = 'alice@example.test';

interface World {
  links: ConvChannelLinkEntity[];
  refs: Map<string, MessageRefHit>;
  verified: Map<number, string>;
  account: Map<number, string>;
  inactive: Set<number>;
  redeemed: RedeemInput[];
  /** Codes cancelled because they were seen in a channel. */
  cancelled?: string[];
  /** `touchInbound` calls: `[channel, instance, senderRef, at]`. */
  touched?: Array<[string, string, string, number]>;
  /** Makes `touchInbound` fail. */
  touchFails?: boolean;
  /** Discord: the app's side of the salons (absent: an app that opens none). */
  salons?: FakeSalonsHost;
  /** Discord: whose own the bot is (absent: the operator's). */
  botOwner?: number;
  /** Discord: false when the app makes the links itself. */
  discordCodes?: boolean;
}

function build(world: World, handlerTimeoutMs = 30_000, windows?: WhatsAppWindows, reads?: (input: ReadByInput) => Array<{ conversationId: string; subjects: string[] }>) {
  useTestKeyEnv();
  const keys = new ConversationKeyService();
  const traces: Array<{ check: string; outcome: ConversationTraceOutcome; fields: Record<string, unknown> }> = [];
  const log: ConversationLog = { trace: (check, outcome, fields = {}) => void traces.push({ check, outcome, fields }) };
  const links = {
    touchInbound: async (channel: string, instance: string, senderRef: string, at: number) => {
      if (world.touchFails) throw new Error('database down');
      (world.touched ??= []).push([channel, instance, senderRef, at]);
      return world.links.some((link) => link.channel === channel && link.instance === instance && link.senderRef === senderRef);
    },
    linkOfSender: async (channel: string, instance: string, senderRef: string) => world.links.find((link) => link.channel === channel && link.instance === instance && link.senderRef === senderRef) ?? null,
    redeem: async (input: RedeemInput) => {
      world.redeemed.push(input);
      return 'linked';
    },
    cancelCodes: async ({ codes }: { codes: readonly string[] }) => (world.cancelled ??= []).push(...codes) > 0 && codes.includes(CODE),
  } as unknown as ConversationLinkService;
  const refs = {
    lookup: async (channel: string, instance: string, ref: string) => world.refs.get(`${channel}|${instance}|${ref}`),
    readBy: async (input: ReadByInput) => reads?.(input) ?? [],
  } as unknown as ConversationMessageRefs;
  const targets = { get: async (userId: number) => (world.verified.has(userId) ? { channel: 'email', address: world.verified.get(userId), secretRef: null, verified: true } : null) } as unknown as ConversationNotifyTargets;
  const directory: ConversationDirectory = { isActive: async (userId) => !world.inactive.has(userId), isAdmin: async () => false, verifiedEmailOf: async (userId) => world.account.get(userId) ?? null };
  const salons = new DiscordSalons(links, keys, directory, log);
  if (world.salons !== undefined) salons.register(world.salons);
  const receipts = new ConversationReadReceipts(links, refs, directory, log);
  const instances = { get: () => ({ ownerUserId: world.botOwner }) } as unknown as InboundInstances;
  const router = new InboundUpdateRouter(
    new InboundLinkCodeHandler(links, log, { discordCodes: world.discordCodes ?? true }),
    links,
    refs,
    targets,
    keys,
    { codec: {} } as unknown as ConversationConnectors,
    { forChannel: () => ({ resolve: async () => undefined }) } as unknown as ConversationCardResolver,
    directory,
    { ...resolveInboundOptions(), handlerTimeoutMs },
    log,
    windows,
    salons,
    receipts,
    instances,
  );
  const ref = (channel: string, raw: string) => keys.refHasher().ref(channel, raw);
  return { router, keys, traces, ref, receipts };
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

const empty = (): World => ({ links: [], refs: new Map(), verified: new Map(), account: new Map(), inactive: new Set(), redeemed: [] });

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

/** What the real connector reads from its Gateway once `events` arrived, as the poll loop ingests it. */
async function discordPolled(keys: ConversationKeyService, ...events: DiscordEvent[]): Promise<{ discord: DiscordConnector; updates: IngestedUpdate[] }> {
  const gateway = new FakeDiscordGateway();
  const line = { position: null, socket: (url: string) => gateway.open(url), pollWaitMs: 5, servers: {} };
  const discord = new DiscordConnector({ token: fakeDiscordToken(), applicationId: DISCORD_APP, http: new FakeDiscordRest(), redactor: maskKnownSecrets, gateway: line });
  await discord.poll();
  gateway.push(...events);
  const polled = await ingestPolled(discord, { context: { t: 1, refOf: keys.refHasher().forChannel('discord') } });
  discord.closeGateway();
  expect(polled.ok).toBe(true);
  return { discord, updates: (polled as { updates: IngestedUpdate[] }).updates };
}

describe('InboundUpdateRouter — Discord (lot C9.3)', () => {
  beforeAll(() => useTestKeyEnv());

  it('`link <code>` typed in a direct message to the bot (the Gateway\'s parse) is consumed: the person\'s keyed reference, her `user:<id>` address, her label', async () => {
    const world = empty();
    const { router, keys, ref } = build(world);
    const { discord, updates } = await discordPolled(keys, discordDm(`link ${CODE}`));
    expect(await router.dispatch(updates[0], router.contextFor('discord', discord, 'poll', 1))).toBe('handled');
    expect(world.redeemed).toEqual([expect.objectContaining({ channel: 'discord', instance: DISCORD_APP, code: CODE, senderRef: ref('discord', userRawId(DISCORD_USER)), address: `user:${DISCORD_USER}`, label: 'Ana' })]);
    expect(JSON.stringify(world.redeemed)).not.toContain(`"${DISCORD_USER}"`);
  });

  it('a press names the direct message\'s channel: the person keeps her linked `user:<id>` address', async () => {
    const world = empty();
    const { router, keys, ref } = build(world);
    const address = `user:${DISCORD_USER}`;
    world.links.push({ id: 'd1', channel: 'discord', instance: DISCORD_APP, userId: ALICE, senderRef: ref('discord', userRawId(DISCORD_USER)), address } as ConvChannelLinkEntity);
    const { discord, updates } = await discordPolled(keys, discordPress('x1.payload'));
    expect(updates[0]).toMatchObject({ type: 'press', reply: { address: DISCORD_DM } });
    expect(await router.contextFor('discord', discord, 'poll', 1).identityOf(updates[0])).toEqual({ userId: ALICE, source: 'code', linkId: 'd1', address });
  });

  it('an app that makes the links itself: a code typed to the bot links nobody and is a message like any other', async () => {
    const world: World = { ...empty(), discordCodes: false };
    const { router, keys } = build(world);
    let ran = 0;
    router.register({ handle: () => (ran += 1, true) });
    const { discord, updates } = await discordPolled(keys, discordDm(`link ${CODE}`));
    expect(await router.dispatch(updates[0], router.contextFor('discord', discord, 'poll', 1))).toBe('handled');
    expect([world.redeemed, ran]).toEqual([[], 1]);
  });

  it('a bot that is somebody\'s own knows its owner alone: a link of anybody else on it, by a race or left behind, is nobody', async () => {
    const world: World = { ...empty(), botOwner: ALICE };
    const { router, keys, ref } = build(world);
    const linked = (userId: number) => ({ id: 'd1', channel: 'discord', instance: DISCORD_APP, userId, senderRef: ref('discord', userRawId(DISCORD_USER)), address: `user:${DISCORD_USER}` }) as ConvChannelLinkEntity;
    const { discord, updates } = await discordPolled(keys, discordDm('hello'), discordPress('x1.payload'));
    const context = router.contextFor('discord', discord, 'poll', 1);
    world.links = [linked(8)];
    for (const update of updates) expect(await context.identityOf(update)).toBeNull();
    world.links = [linked(ALICE)];
    for (const update of updates) expect(await context.identityOf(update)).toMatchObject({ userId: ALICE });
  });

  it('a message handed over again (a new owner resuming the session) runs nothing again: DUPLICATE_UPDATE', async () => {
    const { router, keys, traces } = build(empty());
    let ran = 0;
    router.register({ handle: () => (ran += 1, true) });
    const { discord, updates } = await discordPolled(keys, discordDm('hello'));
    const context = router.contextFor('discord', discord, 'poll', 1);
    expect(await router.dispatch(updates[0], context)).toBe('handled');
    expect(await router.dispatch(updates[0], context)).toBe('handled');
    expect(ran).toBe(1);
    expect(traces.filter((trace) => trace.fields.code === 'DUPLICATE_UPDATE')).toEqual([{ check: 'conversation.channel.discord.inbound', outcome: 'info', fields: { code: 'DUPLICATE_UPDATE', instance: DISCORD_APP } }]);
  });
});

describe('InboundUpdateRouter — Discord\'s salons: a channel obeys the person it was opened for, and nobody else', () => {
  beforeAll(() => useTestKeyEnv());
  const BOB = 8;
  const HERS = `user:${DISCORD_USER}`;
  const STRANGE = '100000000000000077';

  /** Alice (`DISCORD_USER`) owns `DISCORD_SALON`, Bob (`DISCORD_FRIEND`) `DISCORD_OTHER_SALON`; both linked their accounts. The app's handler records what reaches it, and as whom. */
  function open(handlerTimeoutMs?: number) {
    const salons = new FakeSalonsHost();
    const world: World = { ...empty(), salons };
    const built = build(world, handlerTimeoutMs);
    const link = (id: string, userId: number, user: string) => ({ id, channel: 'discord', instance: DISCORD_APP, userId, senderRef: built.ref('discord', userRawId(user)), address: `user:${user}` }) as ConvChannelLinkEntity;
    world.links.push(link('d1', ALICE, DISCORD_USER), link('d2', BOB, DISCORD_FRIEND));
    const reached: Array<InboundIdentity | null> = [];
    built.router.register({ handle: async (update, context) => (reached.push(await context.identityOf(update)), true) });
    const say = async (now: number, ...events: DiscordEvent[]) => {
      const { discord, updates } = await discordPolled(built.keys, ...events);
      const context = built.router.contextFor('discord', discord, 'poll', now);
      const verdicts: string[] = [];
      for (const update of updates) verdicts.push(await built.router.dispatch(update, context));
      return { verdicts, updates, context };
    };
    const codes = () => built.traces.map((trace) => trace.fields.code);
    return { ...built, world, salons, reached, say, codes };
  }

  it('her own words there are handled as hers: `place` is the salon, `address` stays her own; the direct message has no place', async () => {
    const { say, reached } = open();
    expect((await say(1, discordSalonMessage('hello'), discordDm('hello'))).verdicts).toEqual(['handled', 'handled']);
    const hers = { userId: ALICE, source: 'code', linkId: 'd1', address: HERS };
    expect(reached).toEqual([{ ...hers, place: DISCORD_SALON }, hers]);
  });

  it('a stranger\'s server is not heard: nothing handled, redeemed or remembered, one trace an hour however much is written there', async () => {
    const { say, reached, codes, traces, world } = open();
    const strange = (text: string) => discordSalonMessage(text, { channel_id: STRANGE, ...discordAuthor('100000000000000066') });
    expect((await say(1, strange('one'), strange('two'), strange('three'))).verdicts).toEqual(['handled', 'handled', 'handled']);
    // The person herself is not heard in a channel that is not the app's.
    await say(2, discordSalonMessage('is anyone here?', { channel_id: STRANGE }));
    expect(codes()).toEqual(['UNKNOWN_SALON']);
    await say(1 + UNKNOWN_SALON_TRACE_MS, strange('four'));
    expect(codes()).toEqual(['UNKNOWN_SALON', 'UNKNOWN_SALON']);
    expect(traces[0]).toEqual({ check: 'conversation.channel.discord.inbound', outcome: 'info', fields: { code: 'UNKNOWN_SALON', instance: DISCORD_APP } });
    expect([reached, world.redeemed]).toEqual([[], []]);
  });

  it('a friend invited in her server is not obeyed there, linked or not, by a word or by a button; nor is she in his', async () => {
    const { say, reached, codes } = open();
    const { verdicts } = await say(1,
      discordSalonMessage('delete everything', discordAuthor(DISCORD_FRIEND)),
      discordSalonMessage('delete everything', discordAuthor('100000000000000066')),
      discordSalonPress('x1.payload', DISCORD_FRIEND),
      discordSalonPress('x1.payload', '100000000000000066'),
      discordSalonMessage('hello', { channel_id: DISCORD_OTHER_SALON }));
    expect(verdicts).toEqual(Array(5).fill('handled'));
    expect(reached).toEqual([]);
    expect(codes()).toEqual(Array(5).fill('NOT_SALON_OWNER'));
  });

  it('a press names its place when it is a salon of hers; from the direct message (a channel too) it has none', async () => {
    const { say, reached } = open();
    await say(1, discordSalonPress('x1.payload'), discordPress('x1.payload'));
    expect(reached.map((identity) => [identity?.userId, identity?.address, identity?.place])).toEqual([[ALICE, HERS, DISCORD_SALON], [ALICE, HERS, undefined]]);
  });

  it('on a bot that is somebody else\'s own, her salon obeys nobody, her link and the app\'s row notwithstanding', async () => {
    const { say, reached, codes, world } = open();
    world.botOwner = BOB;
    await say(1, discordSalonMessage('hello'), discordSalonPress('x1.payload'));
    expect([reached, codes()]).toEqual([[], ['NOT_SALON_OWNER', 'NOT_SALON_OWNER']]);
  });

  it('her link removed, or her account no longer active, while the salon lives: she is not heard there any more', async () => {
    const { say, reached, codes, world } = open();
    world.inactive.add(ALICE);
    await say(1, discordSalonMessage('hello'), discordSalonPress('x1.payload'));
    world.inactive.clear();
    world.links.splice(0, 1);
    await say(2, discordSalonMessage('hello'), discordSalonPress('x1.payload'));
    expect(codes()).toEqual(['INACTIVE', 'INACTIVE', 'NOT_SALON_OWNER', 'NOT_SALON_OWNER']);
    expect(reached).toEqual([]);
  });

  it('a link code typed in a channel of a server is never redeemed but cancelled, whoever\'s channel it is and however it is written; the app never sees it', async () => {
    const { say, reached, codes, world, traces } = open();
    const unlinked = discordAuthor('100000000000000066');
    const { verdicts } = await say(1,
      discordSalonMessage(`link ${CODE}`), discordSalonMessage(CODE, unlinked), discordSalonMessage(`/link ${CODE}`, { channel_id: STRANGE, ...unlinked }),
      discordSalonMessage(`<@${DISCORD_APP}> link ${CODE}`, { channel_id: STRANGE, ...unlinked, mentions: [{ id: DISCORD_APP, username: 'hub', bot: true }] }));
    expect(verdicts).toEqual(Array(4).fill('handled'));
    expect(codes()).toEqual(Array(4).fill('LINK_CODE_IN_SALON'));
    expect([reached, world.redeemed, world.cancelled]).toEqual([[], [], Array(4).fill(CODE)]);
    expect(JSON.stringify(traces)).not.toContain(CODE);
  });

  it('a live code shown inside a sentence is cancelled too, and the sentence goes no further; a word that only looks like one stops nothing', async () => {
    const { say, reached, codes, world } = open();
    await say(1, discordSalonMessage(`my code is "${CODE}", what do I do with it?`), discordSalonMessage(`or __${CODE}__ ?`), discordSalonMessage(`why did build ${'b'.repeat(43)} fail?`));
    expect(codes().slice(0, 2)).toEqual(['LINK_CODE_IN_SALON', 'LINK_CODE_IN_SALON']);
    expect(world.cancelled).toEqual([CODE, CODE, 'b'.repeat(43)]);
    expect([reached.length, world.redeemed]).toEqual([1, []]);
  });

  it('an update handed over again: hers runs once; a refused one is refused again, and takes no place among the seen ones', async () => {
    const { say, router, reached, codes } = open();
    const { updates, context } = await say(1, discordSalonMessage('hello'), discordSalonMessage('hello', discordAuthor(DISCORD_FRIEND)));
    for (const update of updates) expect(await router.dispatch(update, context)).toBe('handled');
    expect(reached).toHaveLength(1);
    expect(codes()).toEqual(['NOT_SALON_OWNER', 'DUPLICATE_UPDATE', 'NOT_SALON_OWNER']);
  });

  it('fails closed: an app that says nothing of the salon, that throws, that never answers, or a link that cannot be read', async () => {
    const { say, reached, codes, salons, world } = open(50);
    salons.ownerOf = async () => { throw new Error('boom'); };
    expect((await say(1, discordSalonMessage('hello'))).verdicts).toEqual(['handled']);
    salons.ownerOf = () => new Promise<number>(() => undefined);
    expect((await say(1, discordSalonMessage('hello'))).verdicts).toEqual(['failed']);
    salons.ownerOf = async () => ALICE;
    Object.defineProperty(world.links, 'find', { value: () => { throw new Error('database down'); } });
    expect((await say(1, discordSalonMessage('hello'))).verdicts).toEqual(['failed']);
    expect(codes()).toEqual(['HOST_FAILED', 'UNKNOWN_SALON', 'HANDLER_TIMEOUT', 'HANDLER_FAILED']);
    const none = open();
    none.salons.owners.clear();
    await none.say(1, discordSalonMessage('hello'));
    expect([...reached, ...none.reached]).toEqual([]);
  });

  it('`identityOf` holds on its own: in a salon that is not hers a linked person is nobody', async () => {
    const { say } = open();
    const { updates, context } = await say(1, discordSalonMessage('x', { channel_id: DISCORD_OTHER_SALON }), discordSalonMessage('x', { channel_id: STRANGE }), discordSalonPress('x1.p', DISCORD_USER, DISCORD_OTHER_SALON));
    for (const update of updates) expect(await context.identityOf(update)).toBeNull();
  });

  it('nothing written there, no channel, no person in a trace', async () => {
    const { say, traces } = open();
    await say(1, discordSalonMessage('a private sentence'), discordSalonMessage('a private sentence', discordAuthor(DISCORD_FRIEND)), discordSalonMessage('a private sentence', { channel_id: STRANGE }), discordSalonPress('x1.payload', DISCORD_FRIEND));
    expect(traces).toHaveLength(3);
    for (const value of ['private sentence', DISCORD_SALON, STRANGE, DISCORD_USER, DISCORD_FRIEND, 'Zoe', 'Ana', 'x1.payload']) expect(JSON.stringify(traces)).not.toContain(value);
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
    // An address longer than a link holds (254 characters) is never linked (nothing truncated): the code is not spent; one past the old 64-character column is now linked, as its own label.
    await router.dispatch(mail(ref('email', 'x@y'), CODE, undefined, `${'a'.repeat(250)}@example.test`), mailContext);
    expect(world.redeemed).toHaveLength(3);
    const long = `${'a'.repeat(60)}@example.test`;
    await router.dispatch(mail(ref('email', 'x@y'), CODE, undefined, long), mailContext);
    expect(world.redeemed).toHaveLength(4);
    expect(world.redeemed[3]).toMatchObject({ channel: 'email', address: long, label: long });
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

describe('InboundUpdateRouter — WhatsApp (lot C9.5)', () => {
  beforeAll(() => useTestKeyEnv());

  let counter = 0;
  /** A message of `ref`; each one a NEW update reference unless `updateRef` repeats one (a redelivery). */
  const waText = (ref: string, text: string, address = WA_PERSON, updateRef = `whatsapp:${WA_NUMBER_ID}:u${(counter += 1)}`): IngestedUpdate =>
    ({ type: 'inbound', instance: WA_NUMBER_ID, inbound: { t: 1, channel: 'whatsapp', surface: 'whatsapp', sender: { ref, assurance: 'none' }, trust: 'untrusted', updateRef, input: { type: 'text', text } }, reply: { address }, senderLabel: 'Ana Test' }) as IngestedUpdate;
  const whatsapp = (router: InboundUpdateRouter, now = 50_000) => router.contextFor('whatsapp', connector('whatsapp', WA_NUMBER_ID), 'webhook', now);

  it('notes the sender\'s window before any handler (in memory, at the receive time) and on her link after the chain, whatever the verdict', async () => {
    const world = empty();
    const windows = new WhatsAppWindows(new ConversationKeyService());
    const { router, ref } = build(world, 30_000, windows);
    const sender = ref('whatsapp', `usr:${WA_NUMBER_ID}:${WA_PERSON}`);
    let seenInside: number | undefined;
    router.register({ handle: () => ((seenInside = windows.lastInboundAt(WA_NUMBER_ID, WA_PERSON)), false) });
    expect(await router.dispatch(waText(sender, 'hello'), whatsapp(router, 50_000))).toBe('unhandled');
    expect(seenInside).toBe(50_000);
    expect(world.touched).toEqual([['whatsapp', WA_NUMBER_ID, sender, 50_000]]);
    // A later message moves it forward; an older one (a retry delivered late) never shortens it.
    await router.dispatch(waText(sender, 'again'), whatsapp(router, 90_000));
    await router.dispatch(waText(sender, 'late retry'), whatsapp(router, 60_000));
    expect(windows.lastInboundAt(WA_NUMBER_ID, WA_PERSON)).toBe(90_000);
    expect(world.touched?.map((call) => call[3])).toEqual([50_000, 90_000, 60_000]);
  });

  it('a REDELIVERED update (same update reference) is acknowledged as handled, traced DUPLICATE_UPDATE, and runs NOTHING again: no window note, no link touch, no handler', async () => {
    const world = empty();
    const windows = new WhatsAppWindows(new ConversationKeyService());
    const { router, traces, ref } = build(world, 30_000, windows);
    const sender = ref('whatsapp', `usr:${WA_NUMBER_ID}:${WA_PERSON}`);
    let ran = 0;
    router.register({ handle: () => (ran += 1, false) });
    const ofMeta = `whatsapp:${WA_NUMBER_ID}:upd1`;
    expect(await router.dispatch(waText(sender, 'hello', WA_PERSON, ofMeta), whatsapp(router, 50_000))).toBe('unhandled');
    expect(await router.dispatch(waText(sender, 'hello', WA_PERSON, ofMeta), whatsapp(router, 99_000))).toBe('handled');
    expect(ran).toBe(1);
    expect(windows.lastInboundAt(WA_NUMBER_ID, WA_PERSON)).toBe(50_000);
    expect(world.touched).toHaveLength(1);
    expect(traces.filter((trace) => trace.fields.code === 'DUPLICATE_UPDATE')).toEqual([{ check: 'conversation.channel.whatsapp.inbound', outcome: 'info', fields: { code: 'DUPLICATE_UPDATE', instance: WA_NUMBER_ID } }]);
    // Another reference, or the same one on another business number, is a new update.
    await router.dispatch(waText(sender, 'hello', WA_PERSON, `whatsapp:${WA_NUMBER_ID}:upd2`), whatsapp(router));
    await router.dispatch(waText(sender, 'hello', WA_PERSON, ofMeta), router.contextFor('whatsapp', connector('whatsapp', '100000000000002'), 'webhook', 60_000));
    expect(ran).toBe(3);
  });

  it('an update whose chain FAILED is forgotten (its redelivery runs again); a channel that does its own dedupe is never held back', async () => {
    const world = empty();
    const { router, ref } = build(world, 30_000, new WhatsAppWindows(new ConversationKeyService()));
    const sender = ref('whatsapp', `usr:${WA_NUMBER_ID}:${WA_PERSON}`);
    let attempt = 0;
    router.register({ handle: () => { attempt += 1; if (attempt === 1) throw new Error('boom'); return true; } });
    const same = `whatsapp:${WA_NUMBER_ID}:upd9`;
    expect(await router.dispatch(waText(sender, 'x', WA_PERSON, same), whatsapp(router))).toBe('failed');
    expect(await router.dispatch(waText(sender, 'x', WA_PERSON, same), whatsapp(router))).toBe('handled');
    expect(attempt).toBe(2);
    expect(await router.dispatch(waText(sender, 'x', WA_PERSON, same), whatsapp(router))).toBe('handled');
    expect(attempt).toBe(2);
    // Slack keeps its own dedupe (the app's, by update reference): the router runs every update it is given.
    const slack = router.contextFor('slack', connector('slack', 'T01'), 'events', 5);
    await router.dispatch(slackText(ref('slack', 'usr:T01:U01'), 'hi'), slack);
    await router.dispatch(slackText(ref('slack', 'usr:T01:U01'), 'hi'), slack);
    expect(attempt).toBe(4);
  });

  it('the seen set is bounded in time and size: a reference older than 48 h runs again, the oldest of more than 10 000 are forgotten', () => {
    const seen = new SeenUpdates(1000, 3);
    expect(seen.markOrSeen('i', 'a', 0)).toBe(false);
    expect(seen.markOrSeen('i', 'a', 999)).toBe(true);
    expect(seen.markOrSeen('i', 'a', 1000)).toBe(false);
    for (const ref of ['b', 'c', 'd']) seen.markOrSeen('i', ref, 1001);
    expect(seen.markOrSeen('i', 'a', 1002)).toBe(false);
    expect(seen.markOrSeen('i', 'd', 1003)).toBe(true);
    expect(seen.markOrSeen('j', 'd', 1003)).toBe(false);
    seen.forget('i', 'd');
    expect(seen.markOrSeen('i', 'd', 1004)).toBe(false);
    expect([SEEN_UPDATES_TTL_MS, SEEN_UPDATES_MAX]).toEqual([172_800_000, 10_000]);
  });

  it('touches an EXISTING link BEFORE the handlers run (a slow handler never delays it) and again after the chain only for a link the chain just made', async () => {
    const world = empty();
    const { router, ref } = build(world, 30_000, new WhatsAppWindows(new ConversationKeyService()));
    const sender = ref('whatsapp', `usr:${WA_NUMBER_ID}:${WA_PERSON}`);
    world.links.push({ id: 'w1', channel: 'whatsapp', instance: WA_NUMBER_ID, userId: ALICE, senderRef: sender, address: WA_PERSON } as ConvChannelLinkEntity);
    let touchedInside = 0;
    router.register({ handle: () => ((touchedInside = world.touched?.length ?? 0), true) });
    expect(await router.dispatch(waText(sender, 'hello'), whatsapp(router, 50_000))).toBe('handled');
    expect(touchedInside).toBe(1);
    expect(world.touched).toHaveLength(1);
    // A sender with no link yet (the code message that creates it): touched before (nothing matches), again after the chain that linked her.
    const fresh = ref('whatsapp', `usr:${WA_NUMBER_ID}:${WA_OTHER}`);
    expect(await router.dispatch(waText(fresh, `link ${CODE}`, WA_OTHER), whatsapp(router, 60_000))).toBe('handled');
    expect(world.touched?.filter((call) => call[2] === fresh)).toHaveLength(2);
  });

  it('a stranger\'s message is noted in memory only as a keyed entry (never her number), the link write matches nothing; no other channel is touched', async () => {
    const world = empty();
    const windows = new WhatsAppWindows(new ConversationKeyService());
    const { router, ref } = build(world, 30_000, windows);
    await router.dispatch(waText(ref('whatsapp', `usr:${WA_NUMBER_ID}:${WA_OTHER}`), 'who is this', WA_OTHER), whatsapp(router));
    expect(windows.lastInboundAt(WA_NUMBER_ID, WA_OTHER)).toBe(50_000);
    expect(JSON.stringify(world.touched)).not.toContain(WA_OTHER);
    const slack = router.contextFor('slack', connector('slack', 'T01'), 'events', 5);
    await router.dispatch(slackText(ref('slack', 'usr:T01:U01'), 'hi'), slack);
    expect(world.touched).toHaveLength(1);
  });

  it('a window write that fails is traced by code (no data) and never turns a handled update into a failure', async () => {
    const world = empty();
    world.touchFails = true;
    const { router, traces, ref } = build(world, 30_000, new WhatsAppWindows(new ConversationKeyService()));
    router.register({ handle: () => true });
    expect(await router.dispatch(waText(ref('whatsapp', `usr:${WA_NUMBER_ID}:${WA_PERSON}`), 'hello'), whatsapp(router))).toBe('handled');
    expect(traces).toContainEqual({ check: 'conversation.channel.whatsapp.inbound', outcome: 'info', fields: { code: 'WINDOW_NOT_RECORDED', instance: WA_NUMBER_ID } });
    expect(JSON.stringify(traces)).not.toContain('database down');
  });

  it('a code sent to the business number links WITHOUT a label (no profile name kept, never the number as a label); the address is the person\'s wa_id', async () => {
    const world = empty();
    const { router, ref } = build(world, 30_000, new WhatsAppWindows(new ConversationKeyService()));
    const sender = ref('whatsapp', `usr:${WA_NUMBER_ID}:${WA_PERSON}`);
    expect(await router.dispatch(waText(sender, `link ${CODE}`), whatsapp(router))).toBe('handled');
    expect(world.redeemed).toHaveLength(1);
    expect(world.redeemed[0]).toMatchObject({ channel: 'whatsapp', instance: WA_NUMBER_ID, code: CODE, senderRef: sender, address: WA_PERSON });
    expect(world.redeemed[0].label).toBeUndefined();
    expect(labelOf('whatsapp', WA_PERSON, 'Ana Test')).toEqual({});
    expect(labelOf('email', 'a@b.test', undefined)).toEqual({ label: 'a@b.test' });
    expect(labelOf('slack', 'D1', 'Ana')).toEqual({ label: 'Ana' });
    expect(labelOf('matrix', 'r', 'x'.repeat(65))).toEqual({ label: 'x'.repeat(65) });
    expect(labelOf('matrix', 'r', 'x'.repeat(320))).toEqual({ label: 'x'.repeat(320) });
    expect(labelOf('matrix', 'r', 'x'.repeat(321))).toEqual({});
  });

  it('identity is the link of THIS instance only: the same person on another business number, or an unlinked one, is nobody; a reply names a message sent to her only', async () => {
    const world = empty();
    const { router, ref } = build(world, 30_000, new WhatsAppWindows(new ConversationKeyService()));
    const sender = ref('whatsapp', `usr:${WA_NUMBER_ID}:${WA_PERSON}`);
    world.links.push({ id: 'w1', channel: 'whatsapp', instance: WA_NUMBER_ID, userId: ALICE, senderRef: sender, address: WA_PERSON } as ConvChannelLinkEntity);
    const here = whatsapp(router);
    expect(await here.identityOf(waText(sender, 'hi'))).toEqual({ userId: ALICE, source: 'code', linkId: 'w1', address: WA_PERSON });
    expect(await router.contextFor('whatsapp', connector('whatsapp', '100000000000002'), 'webhook', 1).identityOf(waText(sender, 'hi'))).toBeNull();
    expect(await here.identityOf(waText(ref('whatsapp', `usr:${WA_NUMBER_ID}:${WA_OTHER}`), 'hi', WA_OTHER))).toBeNull();
    const reply = { ...(waText(sender, 'ok') as Extract<IngestedUpdate, { type: 'inbound' }>), replyToRef: ref('whatsapp', 'msg:wamid.X') } as Extract<IngestedUpdate, { type: 'inbound' }>;
    world.refs.set(`whatsapp|${WA_NUMBER_ID}|${ref('whatsapp', 'msg:wamid.X')}`, { conversationId: 'msg:c1', subject: '', userId: 99 });
    expect(await here.replyTargetOf(reply, ALICE)).toBeNull();
    world.refs.set(`whatsapp|${WA_NUMBER_ID}|${ref('whatsapp', 'msg:wamid.X')}`, { conversationId: 'msg:c1', subject: '', userId: ALICE });
    expect(await here.replyTargetOf(reply, ALICE)).toMatchObject({ conversationId: 'msg:c1' });
  });
});

describe('InboundUpdateRouter — read receipts', () => {
  const receipt = (channel: string, instance: string, senderRef: string, messageRefs: string[]): IngestedUpdate =>
    ({ type: 'receipt', instance, envelope: { channel, sender: { ref: senderRef, assurance: 'none' }, trust: 'untrusted', updateRef: `${channel}:${instance}:r1` }, messageRefs }) as unknown as IngestedUpdate;

  it('goes to the app\'s receipt listeners, never to a handler; Matrix reads up to the message, WhatsApp the messages named', async () => {
    const world = empty();
    const asked: ReadByInput[] = [];
    const { router, receipts, ref, traces } = build(world, 30_000, undefined, (input) => (asked.push(input), [{ conversationId: 'msg:c1', subjects: ['m9'] }]));
    let handled = 0;
    router.register({ handle: () => ((handled += 1), true) });
    const told: ChannelReadEvent[] = [];
    receipts.register((event) => void told.push(event));
    for (const channel of ['matrix', 'whatsapp'] as const) {
      const sender = ref(channel, 'usr:A:ana');
      world.links.push({ id: channel, channel, instance: 'A', userId: ALICE, senderRef: sender, address: 'x' } as ConvChannelLinkEntity);
      expect(await router.dispatch(receipt(channel, 'A', sender, ['r1:m']), router.contextFor(channel, connector(channel, 'A'), 'poll', 1))).toBe('handled');
    }
    expect(handled).toBe(0);
    expect(asked).toEqual([{ channel: 'matrix', instance: 'A', userId: ALICE, refs: ['r1:m'], upTo: true }, { channel: 'whatsapp', instance: 'A', userId: ALICE, refs: ['r1:m'], upTo: false }]);
    expect(told).toEqual([{ userId: ALICE, channel: 'matrix', instance: 'A', read: [{ conversationId: 'msg:c1', subjects: ['m9'] }] }, { userId: ALICE, channel: 'whatsapp', instance: 'A', read: [{ conversationId: 'msg:c1', subjects: ['m9'] }] }]);
    expect(traces.map((trace) => trace.fields)).toEqual([{ code: 'RECEIPT', instance: 'A', count: 1 }, { code: 'RECEIPT', instance: 'A', count: 1 }]);
  });

  it('a stranger, a link of another instance and an inactive account read nothing; a listener that throws is a failure by code', async () => {
    const world = empty();
    const { router, receipts, ref, traces } = build(world, 30_000, undefined, () => [{ conversationId: 'msg:c1', subjects: ['m9'] }]);
    const told: ChannelReadEvent[] = [];
    const remove = receipts.register((event) => void told.push(event));
    const sender = ref('matrix', 'usr:A:ana');
    world.links.push({ id: 'l', channel: 'matrix', instance: 'A', userId: ALICE, senderRef: sender, address: 'x' } as ConvChannelLinkEntity);
    const on = (instance: string, who: string) => router.dispatch(receipt('matrix', instance, who, ['r1:m']), router.contextFor('matrix', connector('matrix', instance), 'poll', 1));
    await on('A', ref('matrix', 'usr:A:eve'));
    await on('B', sender);
    world.inactive.add(ALICE);
    await on('A', sender);
    expect(told).toEqual([]);
    expect(traces.map((trace) => trace.fields.code)).toEqual(['RECEIPT_UNKNOWN', 'RECEIPT_UNKNOWN', 'RECEIPT_UNKNOWN']);
    world.inactive.clear();
    remove();
    receipts.register(() => Promise.reject(new Error('private words')));
    expect(await on('A', sender)).toBe('failed');
    expect(JSON.stringify(traces)).not.toContain('private words');
  });
});
