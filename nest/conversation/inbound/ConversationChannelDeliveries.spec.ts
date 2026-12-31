/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Deliveries to a person on a webhook channel (lot C9.2): the address is the person's code link on a running instance (never one the app names), the
// target reaches the delivery host for THAT request only, the text fits Slack's limits.
import { beforeAll, describe, expect, it } from '@jest/globals';
import type { DeliveryResult, SeenRequest } from '../core/connectors/core/cjs';
import type { DeliverRequest } from '../core/kits/nest';
import type { ConvChannelLinkEntity } from '../entities/ConvChannelLinkEntity';
import { channelDeliveryFor } from '../host/channelDeliveryContext';
import type { ConversationConnectors } from '../host/ConversationConnectors';
import { ConversationKeyService } from '../host/ConversationKeyService';
import { ConversationLinkRefusals } from '../links/ConversationLinkRefusals';
import type { ConversationLinkService } from '../links/ConversationLinkService';
import { ConversationLinkListeners, type LinkRefusedEvent } from '../links/linkListeners';
import type { ConversationDirectory, ConversationLog, ResolvedDelivery } from '../ports';
import { DEFAULT_PARTICIPANT_RULE } from '../tickets/ticketPorts';
import { userRawId, WINDOW_MS } from '../core/connectors/whatsapp/cjs';
import { useTestKeyEnv } from '../testing/conversationHarness';
import { WA_NUMBER_ID, WA_OTHER, WA_PERSON, waLeaksNumber } from '../testing/whatsappWebhooks.testkit';
import { ConversationChannelDeliveries, OUTSIDE_WINDOW, PEER_UNVERIFIED, TEXT_LIMITS, cardRowsOf, plainTextPlan, type ChannelCardSend } from './ConversationChannelDeliveries';
import type { DiscordFleet } from './DiscordFleet';
import type { DiscordSalons } from './DiscordSalons';
import type { InboundInstances } from './InboundInstances';
import { WhatsAppWindows } from './whatsappWindows';

function build(links: Array<Partial<ConvChannelLinkEntity>>, running: string[], inactive = false, keys: ConversationKeyService = {} as unknown as ConversationKeyService, windows?: WhatsAppWindows, refusals?: ConversationLinkRefusals, delivered?: DeliveryResult, discordFleet?: DiscordFleet, salons?: DiscordSalons) {
  const seen: Array<{ request: DeliverRequest; target: ResolvedDelivery | undefined; other: ResolvedDelivery | undefined }> = [];
  const connectors = {
    registry: {
      deliver: async (request: DeliverRequest): Promise<DeliveryResult> => {
        seen.push({ request, target: channelDeliveryFor(request), other: channelDeliveryFor({ ...request, key: `${request.key}x` }) });
        return delivered ?? { status: 'sent' };
      },
    },
  } as unknown as ConversationConnectors;
  const linkService = { linksOf: async () => links as ConvChannelLinkEntity[] } as unknown as ConversationLinkService;
  const instances = { get: (_channel: string, instance: string) => (running.includes(instance) ? { instance } : undefined) } as unknown as InboundInstances;
  const directory: ConversationDirectory = { isActive: async () => !inactive, isAdmin: async () => false };
  const traces: string[] = [];
  const log: ConversationLog = { trace: (check, outcome, fields) => void traces.push(`${check} ${outcome} ${JSON.stringify(fields)}`) };
  const deliveries = new ConversationChannelDeliveries(instances, linkService, connectors, directory, { participants: DEFAULT_PARTICIPANT_RULE }, log, keys, undefined, windows, refusals, discordFleet, salons);
  return { deliveries, seen, traces };
}

describe('ConversationChannelDeliveries', () => {
  it('delivers to the person\'s link on a running instance: the target reaches the delivery host for that request only', async () => {
    const { deliveries, seen, traces } = build([{ instance: 'T0GONE', address: 'D0OLD' }, { instance: 'T01', address: 'D01' }], ['T01']);
    const result = await deliveries.sendText({ userId: 7, channel: 'slack', key: 'k1', text: 'Bonjour', conversationId: 'msg:c1', replyRefs: { subject: '' } });
    expect(result).toEqual({ status: 'sent', instance: 'T01' });
    expect(seen).toHaveLength(1);
    expect(seen[0].request).toMatchObject({ channel: 'slack', recipient: 'u:7', key: 'k1', edit: false });
    expect(seen[0].target).toMatchObject({ target: { address: 'D01' }, instance: 'T01', userId: 7, conversationId: 'msg:c1', replyRefs: { subject: '' } });
    // Only Matrix names a peer: a Slack target is the address alone.
    expect(seen[0].target?.target).toEqual({ address: 'D01' });
    expect(seen[0].other).toBeUndefined();
    expect(channelDeliveryFor(seen[0].request)).toBeUndefined();
    expect(traces).toEqual(['conversation.channel.slack.delivered ok {"status":"sent","instance":"T01"}']);
  });

  it('a silent text says so to the connector; an ordinary one says nothing of it', async () => {
    const { deliveries, seen } = build([{ instance: 'T01', address: 'D01' }], ['T01']);
    await deliveries.sendText({ userId: 7, channel: 'discord', key: 'k1', text: 'Bonjour', silent: true });
    await deliveries.sendText({ userId: 7, channel: 'discord', key: 'k2', text: 'Bonjour' });
    expect(seen.map(({ target }) => target?.target)).toEqual([{ address: 'D01', silent: true }, { address: 'D01' }]);
  });

  it('sends nothing without a live link, to an inactive account, or with a subject that is not opaque', async () => {
    expect(await build([{ instance: 'T0GONE', address: 'D0OLD' }], ['T01']).deliveries.sendText({ userId: 7, channel: 'slack', key: 'k', text: 'x' })).toMatchObject({ status: 'skipped', code: 'NO_LINK' });
    expect(await build([{ instance: 'T01', address: 'D01' }], ['T01'], true).deliveries.sendText({ userId: 7, channel: 'slack', key: 'k', text: 'x' })).toMatchObject({ status: 'skipped', code: 'INACTIVE' });
    const odd = build([{ instance: 'T01', address: 'D01' }], ['T01']);
    expect(await odd.deliveries.sendText({ userId: 7, channel: 'slack', key: 'k', text: 'x', conversationId: 'msg:c1', replyRefs: { subject: 'Alice <a@b>' } })).toMatchObject({ status: 'failed', code: 'SUBJECT_NOT_OPAQUE' });
    expect(odd.seen).toHaveLength(0);
  });

  it('Discord (lot C9.3): to the person\'s `user:<id>` link (the connector opens the direct message), in chunks of 2000 units at most', async () => {
    const { deliveries, seen, traces } = build([{ instance: '100000000000000001', address: 'user:100000000000000002' }], ['100000000000000001']);
    const result = await deliveries.sendText({ userId: 7, channel: 'discord', key: 'k2', text: `${'a'.repeat(1900)}\n${'b'.repeat(1900)}` });
    expect(result).toEqual({ status: 'sent', instance: '100000000000000001' });
    expect(seen[0].request).toMatchObject({ channel: 'discord', recipient: 'u:7', key: 'k2' });
    expect(seen[0].target).toMatchObject({ target: { address: 'user:100000000000000002' }, instance: '100000000000000001', userId: 7 });
    expect(seen[0].request.plan?.chunks.map((chunk) => chunk.length)).toEqual([1900, 1900]);
    expect(traces).toEqual(['conversation.channel.discord.delivered ok {"status":"sent","instance":"100000000000000001"}']);
    const long = plainTextPlan('x'.repeat(9000), TEXT_LIMITS.discord);
    expect(long.chunks).toHaveLength(3);
    for (const chunk of long.chunks) expect(chunk.length).toBeLessThanOrEqual(2000);
  });

  it('Discord: nothing goes to a person through a bot that is somebody else\'s own', async () => {
    const { deliveries, seen } = build([{ instance: '100000000000000001', address: 'user:100000000000000002' }], []);
    (deliveries as unknown as { instances: { get: unknown } }).instances.get = () => ({ ownerUserId: 8 });
    expect(await deliveries.sendText({ userId: 7, channel: 'discord', key: 'k', text: 'x' })).toMatchObject({ status: 'skipped', code: 'NO_LINK' });
    expect([await deliveries.reachable(7, 'discord'), seen]).toEqual([false, []]);
  });

  it('Discord: a token of ANOTHER application (the poll\'s finding) sends nothing: nothing reaches the delivery host', async () => {
    const asked: string[] = [];
    const fleet = { sendRefusal: async (instance: string) => (asked.push(instance), 'OTHER_APP') } as unknown as DiscordFleet;
    const { deliveries, seen, traces } = build([{ instance: '100000000000000001', address: 'user:100000000000000002' }], ['100000000000000001'], false, undefined, undefined, undefined, undefined, fleet);
    expect(await deliveries.sendText({ userId: 7, channel: 'discord', key: 'k', text: 'x' })).toEqual({ status: 'failed', failure: 'unauthorized', code: 'OTHER_APP', instance: '100000000000000001' });
    expect(asked).toEqual(['100000000000000001']);
    expect(seen).toHaveLength(0);
    expect(traces).toEqual([expect.stringContaining('"code":"OTHER_APP"')]);
  });

  it('cuts a long text into Slack\'s chunks (3000 units, 3 at most, the last one marked)', () => {
    expect(plainTextPlan('  court  ')).toMatchObject({ markup: 'plain', chunks: ['court'] });
    expect(plainTextPlan('   ').chunks).toEqual([]);
    const long = plainTextPlan(`${'a'.repeat(2500)}\n${'b'.repeat(2500)}\n${'c'.repeat(9000)}`);
    expect(long.chunks).toHaveLength(3);
    for (const chunk of long.chunks) expect(chunk.length).toBeLessThanOrEqual(3000);
    expect(long.chunks[0]).toBe('a'.repeat(2500));
    expect(long.chunks[2].endsWith('…')).toBe(true);
  });
});

describe('ConversationChannelDeliveries — cards, attachments and a chosen address', () => {
  const APP = '100000000000000001';
  const SECOND_APP = '100000000000000009';
  const HERS = 'user:100000000000000002';
  const ALSO_HERS = 'user:100000000000000005';
  const link = (address: string, instance = APP) => ({ instance, address });
  const card: ChannelCardSend = { userId: 7, channel: 'discord', conversationId: 'q:card:1', messageId: 'card-1', text: 'Choose', buttons: [{ label: 'Yes', style: 'primary' }, { label: 'No' }], expiresAt: 1_900_000_000_000, edit: false };
  const text = { userId: 7, channel: 'discord' as const, key: 'k', text: 'x' };
  const buttons = (count: number, row?: (at: number) => number) => Array.from({ length: count }, (_, at) => ({ label: `b${at}`, ...(row ? { row: row(at) } : {}) }));

  it('keeps the rows asked when Discord holds them (5 rows of 5), else spreads the buttons evenly, in order', () => {
    expect(cardRowsOf(buttons(3, (at) => (at < 2 ? 0 : 1)))).toEqual([0, 0, 1]);
    expect(cardRowsOf(buttons(3))).toEqual([0, 1, 2]);
    expect(cardRowsOf(buttons(25, (at) => Math.floor(at / 5)))).toEqual(buttons(25).map((_, at) => Math.floor(at / 5)));
    expect(cardRowsOf(buttons(12))).toEqual([0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3]);
    expect(cardRowsOf(buttons(6, () => 0))).toEqual([0, 0, 1, 1, 2, 2]);
    // A row number that comes back is one more row for the connector: six rows here, not two.
    expect(cardRowsOf(buttons(6, (at) => at % 2))).toEqual([0, 0, 1, 1, 2, 2]);
  });

  it('sends a card under its conversation: the signed buttons by index, the card and its expiry to the delivery host, the replies bound to its message id', async () => {
    const { deliveries, seen } = build([link(HERS)], [APP]);
    expect(await deliveries.sendCard({ ...card, edit: true })).toEqual({ status: 'sent', instance: APP });
    expect(seen[0].request).toMatchObject({ channel: 'discord', recipient: 'u:7', key: 'q:card:1', edit: true });
    const part = { source: { type: 'part', index: 0 } };
    expect(seen[0].request.plan).toMatchObject({ chunks: ['Choose'], buttons: [{ ...part, id: 'a0', label: 'Yes', style: 'primary', row: 0, index: 0 }, { ...part, id: 'a1', label: 'No', style: 'neutral', row: 1, index: 1 }] });
    expect(seen[0].target).toMatchObject({ conversationId: 'q:card:1', cards: { conversationId: 'q:card:1', messageId: 'card-1' }, buttonsExpireAt: card.expiresAt, replyRefs: { subject: 'card-1' }, userId: 7, account: HERS, instance: APP });
  });

  it('a card goes through the same doors as a text: nothing for an inactive account, or with a message id that is not opaque', async () => {
    const inactive = build([link(HERS)], [APP], true);
    expect(await inactive.deliveries.sendCard(card)).toMatchObject({ status: 'skipped', code: 'INACTIVE' });
    const open = build([link(HERS)], [APP]);
    expect(await open.deliveries.sendCard({ ...card, messageId: 'Ana <a@b>' })).toMatchObject({ status: 'failed', code: 'SUBJECT_NOT_OPAQUE' });
    expect([...inactive.seen, ...open.seen]).toHaveLength(0);
  });

  it('a card\'s instance is exact (it is edited where it was sent), where a text\'s is only preferred', async () => {
    const both = build([link(HERS), link(HERS, SECOND_APP)], [APP, SECOND_APP]);
    expect((await both.deliveries.sendCard(card)).instance).toBe(APP);
    expect((await both.deliveries.sendCard({ ...card, instance: SECOND_APP })).instance).toBe(SECOND_APP);
    const one = build([link(HERS)], [APP, SECOND_APP]);
    expect(await one.deliveries.sendCard({ ...card, instance: SECOND_APP })).toEqual({ status: 'skipped', code: 'NO_LINK', instance: null });
    expect(one.seen).toHaveLength(0);
    expect((await one.deliveries.sendText({ ...text, instance: SECOND_APP })).instance).toBe(APP);
  });

  it('an `address` names one of the person\'s OWN linked addresses exactly, for a text and for a card: any other is NO_LINK', async () => {
    const own = build([link(HERS), link(ALSO_HERS)], [APP]);
    await own.deliveries.sendText({ ...text, address: ALSO_HERS });
    await own.deliveries.sendCard({ ...card, address: ALSO_HERS });
    expect(own.seen.map((one) => one.target?.target)).toEqual([{ address: ALSO_HERS }, { address: ALSO_HERS }]);
    const stranger = 'user:100000000000000007';
    const refused = build([link(HERS), link(stranger, 'stopped')], [APP]);
    expect(await refused.deliveries.sendText({ ...text, address: stranger })).toMatchObject({ status: 'skipped', code: 'NO_LINK' });
    expect(await refused.deliveries.sendCard({ ...card, address: ALSO_HERS })).toMatchObject({ status: 'skipped', code: 'NO_LINK' });
    expect(refused.seen).toHaveLength(0);
  });

  it('lists every address linked on a running instance, the oldest link first', async () => {
    const { deliveries } = build([link(HERS), link('user:100000000000000008', 'stopped'), link(ALSO_HERS, SECOND_APP)], [APP, SECOND_APP]);
    expect(await deliveries.addressesOf(7, 'discord')).toEqual([{ instance: APP, address: HERS }, { instance: SECOND_APP, address: ALSO_HERS }]);
  });

  it('a text carries its attachments, and a file with no text is still sent; neither is nothing to send', async () => {
    const file = { ref: 'file-1', mime: 'text/plain', name: 'a.txt', size: 2 };
    const { deliveries, seen } = build([link(HERS)], [APP]);
    await deliveries.sendText({ ...text, attachments: [file] });
    expect((await deliveries.sendText({ ...text, key: 'k2', text: '  ', attachments: [file] })).status).toBe('sent');
    expect(seen.map((one) => [one.request.plan?.chunks, one.request.plan?.attachments])).toEqual([[['x'], [file]], [[], [file]]]);
    expect(await deliveries.sendText({ ...text, key: 'k3', text: '  ' })).toMatchObject({ status: 'skipped', code: 'NOTHING_TO_SEND' });
    expect(seen).toHaveLength(2);
  });
});

describe('ConversationChannelDeliveries — a person\'s own salon (Discord)', () => {
  const APP = '100000000000000001';
  const SECOND_APP = '100000000000000009';
  const HERS = 'user:100000000000000002';
  const [SALON, NOT_HERS, UNKNOWN] = ['100000000000000021', '100000000000000031', '100000000000000077'];
  const salons = { ownerOf: async (instance: string, salon: string) => (instance === APP ? ({ [SALON]: 7, [NOT_HERS]: 8 }[salon] ?? null) : null) } as unknown as DiscordSalons;
  const text = { userId: 7, channel: 'discord' as const, key: 'k', text: 'x' };
  const card: ChannelCardSend = { userId: 7, channel: 'discord', conversationId: 'q:card:1', messageId: 'card-1', text: 'Choose', buttons: [{ label: 'Yes' }], expiresAt: 1_900_000_000_000, edit: false };
  const open = (over: { links?: Array<Partial<ConvChannelLinkEntity>>; inactive?: boolean; fleet?: DiscordFleet; salons?: DiscordSalons | null } = {}) =>
    build(over.links ?? [{ instance: APP, address: HERS }], [APP, SECOND_APP], over.inactive, undefined, undefined, undefined, undefined, over.fleet, over.salons === null ? undefined : (over.salons ?? salons));

  it('a text and a card go to the channel, under the same reservation; the account stays the person\'s: only she may press', async () => {
    const { deliveries, seen } = open();
    expect(await deliveries.sendText({ ...text, salon: SALON })).toEqual({ status: 'sent', instance: APP });
    expect(await deliveries.sendCard({ ...card, salon: SALON })).toEqual({ status: 'sent', instance: APP });
    expect(seen.map(({ request, target }) => [request.recipient, request.key, target?.target, target?.account, target?.userId])).toEqual([
      ['u:7', 'k', { address: SALON }, HERS, 7],
      ['u:7', 'q:card:1', { address: SALON }, HERS, 7],
    ]);
  });

  it('NO_SALON, and nothing leaves, not even in private: somebody else\'s channel, one nobody opened, a person\'s address, another bot\'s, an app without salons, another channel kind', async () => {
    const own = open();
    for (const salon of [NOT_HERS, UNKNOWN, HERS, '']) {
      expect(await own.deliveries.sendText({ ...text, salon })).toEqual({ status: 'skipped', code: 'NO_SALON', instance: null });
      expect(await own.deliveries.sendCard({ ...card, salon })).toEqual({ status: 'skipped', code: 'NO_SALON', instance: null });
    }
    const elsewhere = open({ links: [{ instance: SECOND_APP, address: HERS }] });
    expect(await elsewhere.deliveries.sendText({ ...text, salon: SALON })).toMatchObject({ code: 'NO_SALON' });
    const without = open({ salons: null });
    expect(await without.deliveries.sendText({ ...text, salon: SALON })).toMatchObject({ code: 'NO_SALON' });
    const slack = open();
    expect(await slack.deliveries.sendText({ ...text, channel: 'slack', salon: SALON })).toMatchObject({ code: 'NO_SALON' });
    expect([own, elsewhere, without, slack].flatMap((one) => one.seen)).toEqual([]);
    expect(own.traces.join()).not.toMatch(new RegExp(`${NOT_HERS}|${UNKNOWN}|${HERS}`));
  });

  it('her salon opens no other door: no link any more, an inactive account, the token of another application', async () => {
    const unlinked = open({ links: [] });
    expect(await unlinked.deliveries.sendText({ ...text, salon: SALON })).toMatchObject({ status: 'skipped', code: 'NO_LINK' });
    const inactive = open({ inactive: true });
    expect(await inactive.deliveries.sendCard({ ...card, salon: SALON })).toMatchObject({ status: 'skipped', code: 'INACTIVE' });
    const wrong = open({ fleet: { sendRefusal: async () => 'OTHER_APP' } as unknown as DiscordFleet });
    expect(await wrong.deliveries.sendText({ ...text, salon: SALON })).toMatchObject({ status: 'failed', code: 'OTHER_APP' });
    const other = open();
    expect(await other.deliveries.sendText({ ...text, salon: SALON, address: 'user:100000000000000005' })).toMatchObject({ code: 'NO_LINK' });
    expect([unlinked, inactive, wrong, other].flatMap((one) => one.seen)).toEqual([]);
  });
});

describe('ConversationChannelDeliveries — WhatsApp (lot C9.5)', () => {
  const HOUR = 3_600_000;
  beforeAll(() => useTestKeyEnv());

  /** A person's link made the way the module makes it: the keyed reference of `usr:<number id>:<wa_id>`, her `wa_id` as the address. */
  function waLink(keys: ConversationKeyService, over: Partial<ConvChannelLinkEntity> = {}): Partial<ConvChannelLinkEntity> {
    const address = over.address ?? WA_PERSON;
    return { instance: WA_NUMBER_ID, address, senderRef: keys.refHasher().ref('whatsapp', userRawId(WA_NUMBER_ID, address)), lastInboundAt: Date.now() - HOUR, ...over };
  }
  const rig = (over: Partial<ConvChannelLinkEntity> = {}, windows?: WhatsAppWindows) => {
    const keys = new ConversationKeyService();
    return { keys, ...build([waLink(keys, over)], [WA_NUMBER_ID], false, keys, windows) };
  };
  const text = { userId: 7, channel: 'whatsapp' as const, key: 'k1', text: 'Bonjour' };

  it('sends to the person\'s link inside her 24-hour window: the target is her wa_id alone, the account the keyed-reference input (cards revoke by it), 4096-unit chunks at most', async () => {
    const { deliveries, seen, traces } = rig();
    expect(await deliveries.sendText({ ...text, conversationId: 'msg:c1', replyRefs: { subject: '' } })).toEqual({ status: 'sent', instance: WA_NUMBER_ID });
    expect(seen[0].request).toMatchObject({ channel: 'whatsapp', recipient: 'u:7', key: 'k1', edit: false });
    expect(seen[0].target).toMatchObject({ target: { address: WA_PERSON }, instance: WA_NUMBER_ID, userId: 7, conversationId: 'msg:c1', account: userRawId(WA_NUMBER_ID, WA_PERSON), replyRefs: { subject: '' } });
    expect(seen[0].target?.target).toEqual({ address: WA_PERSON });
    expect(traces).toEqual([`conversation.channel.whatsapp.delivered ok {"status":"sent","instance":"${WA_NUMBER_ID}"}`]);
    expect(waLeaksNumber(traces.join(' '))).toBe(false);
    const long = plainTextPlan('x'.repeat(13_000), TEXT_LIMITS.whatsapp);
    expect(long.chunks).toHaveLength(3);
    for (const chunk of long.chunks) expect(chunk.length).toBeLessThanOrEqual(4_000);
  });

  it('OUTSIDE_WINDOW (permanent, traced, nothing reserved nor sent) when her last message is 24 hours old or more, or unknown', async () => {
    for (const lastInboundAt of [Date.now() - WINDOW_MS - 1_000, Date.now() - WINDOW_MS, null]) {
      const { deliveries, seen, traces } = rig({ lastInboundAt });
      expect(await deliveries.sendText(text)).toEqual({ status: 'failed', failure: 'permanent', code: OUTSIDE_WINDOW, instance: WA_NUMBER_ID });
      expect(seen).toHaveLength(0);
      expect(traces).toEqual([`conversation.channel.whatsapp.delivered info {"status":"failed","code":"OUTSIDE_WINDOW","instance":"${WA_NUMBER_ID}"}`]);
    }
    // Just inside: it goes.
    expect((await rig({ lastInboundAt: Date.now() - WINDOW_MS + 60_000 }).deliveries.sendText(text)).status).toBe('sent');
  });

  it('the later of the link\'s time and this process\'s note counts: a message handled a moment ago opens the window before the link was written', async () => {
    const windows = new WhatsAppWindows(new ConversationKeyService());
    const { deliveries, seen } = rig({ lastInboundAt: Date.now() - 3 * WINDOW_MS }, windows);
    expect((await deliveries.sendText(text)).code).toBe(OUTSIDE_WINDOW);
    windows.note(WA_NUMBER_ID, WA_PERSON, Date.now() - 1_000);
    expect(await deliveries.sendText({ ...text, key: 'k2' })).toEqual({ status: 'sent', instance: WA_NUMBER_ID });
    expect(seen).toHaveLength(1);
    // The connector's window is primed with the same time before the call (the host's half of the connector's required `window` option).
    expect(windows.lastInboundAt(WA_NUMBER_ID, WA_PERSON)).toBeGreaterThan(Date.now() - 5_000);
  });

  it('PEER_UNVERIFIED (fail closed, before any window check or call): an address that is not the number the link\'s keyed reference was made from', async () => {
    const keys = new ConversationKeyService();
    const forged = build([waLink(keys, { address: WA_OTHER, senderRef: keys.refHasher().ref('whatsapp', userRawId(WA_NUMBER_ID, WA_PERSON)) })], [WA_NUMBER_ID], false, keys);
    expect(await forged.deliveries.sendText(text)).toEqual({ status: 'failed', failure: 'permanent', code: PEER_UNVERIFIED, instance: WA_NUMBER_ID });
    const otherNumber = build([waLink(keys, { senderRef: keys.refHasher().ref('whatsapp', userRawId('100000000000002', WA_PERSON)) })], [WA_NUMBER_ID], false, keys);
    expect((await otherNumber.deliveries.sendText(text)).code).toBe(PEER_UNVERIFIED);
    const wrongChannelHash = build([waLink(keys, { senderRef: keys.refHasher().ref('slack', userRawId(WA_NUMBER_ID, WA_PERSON)) })], [WA_NUMBER_ID], false, keys);
    expect((await wrongChannelHash.deliveries.sendText(text)).code).toBe(PEER_UNVERIFIED);
    for (const rejected of [forged, otherNumber, wrongChannelHash]) expect(rejected.seen).toHaveLength(0);
    // Even with a closed window the first refusal is the peer's (the address is never trusted).
    const both = build([waLink(keys, { address: WA_OTHER, lastInboundAt: null, senderRef: keys.refHasher().ref('whatsapp', userRawId(WA_NUMBER_ID, WA_PERSON)) })], [WA_NUMBER_ID], false, keys);
    expect((await both.deliveries.sendText(text)).code).toBe(PEER_UNVERIFIED);
    expect(waLeaksNumber(forged.traces.join(' ') + both.traces.join(' '), WA_OTHER)).toBe(false);
  });

  it('the other channels never meet the WhatsApp gates (a Slack link has no window, no keyed address)', async () => {
    const { deliveries, seen } = build([{ instance: 'T01', address: 'D01', lastInboundAt: null }], ['T01']);
    expect((await deliveries.sendText({ userId: 7, channel: 'slack', key: 'k', text: 'x' })).status).toBe('sent');
    expect(seen).toHaveLength(1);
  });
});

describe('ConversationChannelDeliveries — a refused peer reports its link (decision of 2026-12-01)', () => {
  beforeAll(() => useTestKeyEnv());
  const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
  const text = { userId: 7, channel: 'whatsapp' as const, key: 'k1', text: 'Bonjour' };

  /** A WhatsApp link whose address is NOT the number its keyed reference was made from, a host listener that records (or throws), the real refusals service. */
  function rig(options: { hook?: (event: LinkRefusedEvent) => void; delivered?: DeliveryResult; forged?: boolean } = {}) {
    const keys = new ConversationKeyService();
    const address = options.forged === false ? WA_PERSON : WA_OTHER;
    const link = { id: 'link-1', instance: WA_NUMBER_ID, address, senderRef: keys.refHasher().ref('whatsapp', userRawId(WA_NUMBER_ID, WA_PERSON)), lastInboundAt: Date.now() - 3_600_000 };
    const listeners = new ConversationLinkListeners();
    const events: LinkRefusedEvent[] = [];
    listeners.register({ onLinkRefused: (event) => (events.push(event), options.hook?.(event)) });
    const traces: string[] = [];
    const log: ConversationLog = { trace: (check, outcome, fields) => void traces.push(`${check} ${outcome} ${JSON.stringify(fields)}`) };
    const refusals = new ConversationLinkRefusals(listeners, log);
    return { events, refusals, refusalTraces: traces, ...build([link], [WA_NUMBER_ID], false, keys, undefined, refusals, options.delivered) };
  }

  it('PEER_UNVERIFIED: the link is reported ONCE however many sends are refused (a flood), with ids and the code only; the refused sends keep their result and nothing leaves', async () => {
    const { deliveries, events, seen, traces, refusalTraces } = rig();
    for (let at = 0; at < 50; at += 1) expect(await deliveries.sendText({ ...text, key: `k${at}` })).toMatchObject({ status: 'failed', code: PEER_UNVERIFIED });
    await flush();
    expect(seen).toHaveLength(0);
    expect(events).toEqual([{ userId: 7, channel: 'whatsapp', linkId: 'link-1', code: 'PEER_UNVERIFIED' }]);
    expect(JSON.stringify([events, traces, refusalTraces])).not.toContain(WA_OTHER);
    expect(JSON.stringify([events, traces, refusalTraces])).not.toContain(WA_PERSON);
    expect(refusalTraces).toEqual(['conversation.channel.whatsapp.peer info {"code":"NOTICE_REQUESTED","refusal":"PEER_UNVERIFIED"}']);
  });

  it('PEER_MISMATCH from the connector is reported the same way; any other outcome (sent, another code) reports nothing', async () => {
    const mismatch = rig({ forged: false, delivered: { status: 'failed', failure: 'permanent', code: 'PEER_MISMATCH' } });
    expect(await mismatch.deliveries.sendText(text)).toMatchObject({ status: 'failed', code: 'PEER_MISMATCH' });
    await flush();
    expect(mismatch.events).toEqual([{ userId: 7, channel: 'whatsapp', linkId: 'link-1', code: 'PEER_MISMATCH' }]);
    for (const delivered of [undefined, { status: 'failed', failure: 'transient', code: 'RATE_LIMITED' } as DeliveryResult]) {
      const quiet = rig({ forged: false, ...(delivered === undefined ? {} : { delivered }) });
      await quiet.deliveries.sendText(text);
      await flush();
      expect(quiet.events).toEqual([]);
    }
  });

  it('a host hook that throws never breaks the send (same result, no unhandled rejection) and is traced by its code, a violation; without the service nothing is reported', async () => {
    const { deliveries, events, refusalTraces: traces } = rig({ hook: () => { throw new Error('boom: +15550000001'); } });
    expect(await deliveries.sendText(text)).toEqual({ status: 'failed', failure: 'permanent', code: PEER_UNVERIFIED, instance: WA_NUMBER_ID });
    await flush();
    expect(events).toHaveLength(1);
    expect(traces).toContain('conversation.channel.whatsapp.peer violation {"code":"NOTICE_FAILED","refusal":"PEER_UNVERIFIED"}');
    expect(traces.join('')).not.toContain('boom');
    const keys = new ConversationKeyService();
    const bare = build([{ id: 'l', instance: WA_NUMBER_ID, address: WA_OTHER, senderRef: keys.refHasher().ref('whatsapp', userRawId(WA_NUMBER_ID, WA_PERSON)), lastInboundAt: Date.now() }], [WA_NUMBER_ID], false, keys);
    expect(await bare.deliveries.sendText(text)).toMatchObject({ code: PEER_UNVERIFIED });
  });
});

describe('ConversationChannelDeliveries — « read elsewhere »', () => {
  const MXID = '@ana:example.test';
  function marking(channel: string, links: Array<Partial<ConvChannelLinkEntity>>, options: { inactive?: boolean; refusal?: string; bare?: boolean; keys?: ConversationKeyService } = {}) {
    const asked: SeenRequest[] = [];
    const markSeen = async (request: SeenRequest): Promise<DeliveryResult> => (asked.push(request), { status: 'sent' });
    const connectors = { registry: { connector: () => (options.bare === true ? {} : { markSeen }) } } as unknown as ConversationConnectors;
    const instances = { get: (_channel: string, instance: string) => ({ instance }) } as unknown as InboundInstances;
    const directory: ConversationDirectory = { isActive: async () => options.inactive !== true, isAdmin: async () => false };
    const fleet = { sendRefusal: async () => options.refusal ?? null } as unknown as DiscordFleet;
    const deliveries = new ConversationChannelDeliveries(instances, { linksOf: async () => links as ConvChannelLinkEntity[] } as unknown as ConversationLinkService, connectors, directory, { participants: DEFAULT_PARTICIPANT_RULE }, { trace: () => undefined }, options.keys ?? ({} as unknown as ConversationKeyService), undefined, undefined, undefined, fleet);
    return { asked, mark: (instance = 'A') => deliveries.markSeen({ userId: 7, channel: channel as 'slack', instance, refs: ['r1'] }) };
  }

  it('goes to the person\'s own link on that very instance, through the doors of a send', async () => {
    const open = marking('slack', [{ instance: 'A', address: 'D01' }]);
    expect(await open.mark()).toEqual({ status: 'sent' });
    expect(open.asked).toEqual([{ target: { address: 'D01' }, refs: ['r1'] }]);
    expect(await open.mark('B')).toMatchObject({ status: 'skipped', code: 'NO_LINK' });
    const closed = [marking('slack', [{ instance: 'A', address: 'D01' }], { inactive: true }), marking('discord', [{ instance: 'A', address: 'user:1' }], { refusal: 'OTHER_APP' }), marking('whatsapp', [{ instance: 'A', address: '1' }], { bare: true })];
    expect((await Promise.all(closed.map((one) => one.mark()))).map((result) => result.code)).toEqual(['INACTIVE', 'OTHER_APP', 'NO_CONNECTOR']);
    expect(closed.flatMap((one) => one.asked)).toEqual([]);
    expect(open.asked).toHaveLength(1);
  });

  it('Matrix: names the verified peer; a link that cannot prove it marks nothing', async () => {
    useTestKeyEnv();
    const keys = new ConversationKeyService();
    const link = { instance: 'A', address: '!room:example.test', label: MXID };
    const good = marking('matrix', [{ ...link, senderRef: keys.refHasher().ref('matrix', MXID) }], { keys });
    expect(await good.mark()).toEqual({ status: 'sent' });
    expect(good.asked[0].target).toEqual({ address: '!room:example.test', peer: MXID });
    const forged = marking('matrix', [{ ...link, senderRef: keys.refHasher().ref('matrix', '@eve:example.test') }], { keys });
    expect(await forged.mark()).toMatchObject({ status: 'failed', code: PEER_UNVERIFIED });
    expect(forged.asked).toEqual([]);
  });
});
