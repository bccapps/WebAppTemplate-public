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
import { InboundLinkCodeHandler, InboundUpdateRouter, labelOf, type InboundUpdateHandler } from './InboundUpdateRouter';
import { WA_NUMBER_ID, WA_OTHER, WA_PERSON } from '../testing/whatsappWebhooks.testkit';
import { SEEN_UPDATES_MAX, SEEN_UPDATES_TTL_MS, SeenUpdates } from './seenUpdates';
import { WhatsAppWindows } from './whatsappWindows';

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
  /** `touchInbound` calls: `[channel, instance, senderRef, at]`. */
  touched?: Array<[string, string, string, number]>;
  /** Makes `touchInbound` fail. */
  touchFails?: boolean;
}

function build(world: World, handlerTimeoutMs = 30_000, windows?: WhatsAppWindows) {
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
    windows,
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

