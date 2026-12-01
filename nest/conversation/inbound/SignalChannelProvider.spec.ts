/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The Signal channel in `GET /me/channels` (lot C9.6, experimental; RB3 L4): listed while an instance runs, hidden from a person who holds no link while it is off, but still listed
// (unavailable: no bot, so no code) to a person who holds a link, so she can see and remove it.
import { describe, expect, it } from '@jest/globals';
import { ChannelProviders } from '../channels/ChannelProviders';
import { ConversationChannelError } from '../channels/channelErrors';
import type { ConversationLinkService } from '../links/ConversationLinkService';
import { SignalChannelProvider } from './InboundChannelProviders';
import type { InboundInstances } from './InboundInstances';

const LINK = { id: 'l1', instance: 'hub', label: null, createdAt: new Date(0) };

function provider(running: boolean, linked: number[]): SignalChannelProvider {
  const instances = { list: () => (running ? [{ instance: 'hub', label: 'Signal du hub', address: null }] : []) } as unknown as InboundInstances;
  const links = { linksOf: async (userId: number) => (linked.includes(userId) ? [LINK] : []) } as unknown as ConversationLinkService;
  return new SignalChannelProvider(instances, links);
}

describe('SignalChannelProvider', () => {
  it('while an instance runs: listed for everyone, available, a code is issued', async () => {
    const on = provider(true, []);
    expect(await on.listed(9)).toBe(true);
    expect(await on.describe(9)).toMatchObject({ channel: 'signal', available: true, bots: [expect.objectContaining({ instance: 'hub' })] });
  });

  it('off: hidden from a person with no link, listed (available: false, her link, NO bot) to the one who holds a link, and no code is ever offered', async () => {
    const off = provider(false, [7]);
    expect(await off.listed(9)).toBe(false);
    expect(await off.listed(7)).toBe(true);
    const described = await off.describe(7);
    expect(described).toMatchObject({ channel: 'signal', available: false, bots: [], links: [expect.objectContaining({ id: 'l1' })] });
    await expect(off.linkCode(7, undefined)).rejects.toBeInstanceOf(ConversationChannelError);
    const list = await new ChannelProviders().register(off).list(7);
    expect(list.map((channel) => channel.channel)).toEqual(['signal']);
    expect(await new ChannelProviders().register(off).list(9)).toEqual([]);
  });
});
