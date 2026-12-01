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
import { describe, expect, it } from '@jest/globals';
import type { DeliveryResult } from '../core/connectors/core/cjs';
import type { DeliverRequest } from '../core/kits/nest';
import type { ConvChannelLinkEntity } from '../entities/ConvChannelLinkEntity';
import { channelDeliveryFor } from '../host/channelDeliveryContext';
import type { ConversationConnectors } from '../host/ConversationConnectors';
import type { ConversationKeyService } from '../host/ConversationKeyService';
import type { ConversationLinkService } from '../links/ConversationLinkService';
import type { ConversationDirectory, ConversationLog, ResolvedDelivery } from '../ports';
import { DEFAULT_PARTICIPANT_RULE } from '../tickets/ticketPorts';
import { ConversationChannelDeliveries, TEXT_LIMITS, plainTextPlan } from './ConversationChannelDeliveries';
import type { InboundInstances } from './InboundInstances';

function build(links: Array<Partial<ConvChannelLinkEntity>>, running: string[], inactive = false) {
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
  const deliveries = new ConversationChannelDeliveries(instances, linkService, connectors, directory, { participants: DEFAULT_PARTICIPANT_RULE }, log, {} as unknown as ConversationKeyService);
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
