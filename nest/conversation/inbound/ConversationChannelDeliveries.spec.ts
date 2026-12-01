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
import type { DeliveryResult } from '../core/connectors/core/cjs';
import type { DeliverRequest } from '../core/kits/nest';
import type { ConvChannelLinkEntity } from '../entities/ConvChannelLinkEntity';
import { channelDeliveryFor } from '../host/channelDeliveryContext';
import type { ConversationConnectors } from '../host/ConversationConnectors';
import { ConversationKeyService } from '../host/ConversationKeyService';
import type { ConversationLinkService } from '../links/ConversationLinkService';
import type { ConversationDirectory, ConversationLog, ResolvedDelivery } from '../ports';
import { DEFAULT_PARTICIPANT_RULE } from '../tickets/ticketPorts';
import { userRawId, WINDOW_MS } from '../core/connectors/whatsapp/cjs';
import { useTestKeyEnv } from '../testing/conversationHarness';
import { WA_NUMBER_ID, WA_OTHER, WA_PERSON, waLeaksNumber } from '../testing/whatsappWebhooks.testkit';
import { ConversationChannelDeliveries, OUTSIDE_WINDOW, PEER_UNVERIFIED, TEXT_LIMITS, plainTextPlan } from './ConversationChannelDeliveries';
import type { InboundInstances } from './InboundInstances';
import { WhatsAppWindows } from './whatsappWindows';

function build(links: Array<Partial<ConvChannelLinkEntity>>, running: string[], inactive = false, keys: ConversationKeyService = {} as unknown as ConversationKeyService, windows?: WhatsAppWindows) {
  const seen: Array<{ request: DeliverRequest; target: ResolvedDelivery | undefined; other: ResolvedDelivery | undefined }> = [];
  const connectors = {
    registry: {
      deliver: async (request: DeliverRequest): Promise<DeliveryResult> => {
        seen.push({ request, target: channelDeliveryFor(request), other: channelDeliveryFor({ ...request, key: `${request.key}x` }) });
        return { status: 'sent' };
      },
    },
  } as unknown as ConversationConnectors;
  const linkService = { linksOf: async () => links as ConvChannelLinkEntity[] } as unknown as ConversationLinkService;
  const instances = { get: (_channel: string, instance: string) => (running.includes(instance) ? { instance } : undefined) } as unknown as InboundInstances;
  const directory: ConversationDirectory = { isActive: async () => !inactive, isAdmin: async () => false };
  const traces: string[] = [];
  const log: ConversationLog = { trace: (check, outcome, fields) => void traces.push(`${check} ${outcome} ${JSON.stringify(fields)}`) };
  const deliveries = new ConversationChannelDeliveries(instances, linkService, connectors, directory, { participants: DEFAULT_PARTICIPANT_RULE }, log, keys, undefined, windows);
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

