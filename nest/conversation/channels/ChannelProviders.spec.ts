/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { describe, expect, it } from '@jest/globals';
import type { ConversationChannelDto } from './channelDtos';
import { ChannelProviders, type ConversationChannelProvider } from './ChannelProviders';

const provider = (channel: string, available = true): ConversationChannelProvider => ({ channel, describe: async (userId): Promise<ConversationChannelDto> => ({ channel, available: available && userId > 0, bots: [], links: [] }) });

describe('ChannelProviders', () => {
  it('lists every registered channel for a user, in registration order', async () => {
    const providers = new ChannelProviders().register(provider('telegram')).register(provider('email'));
    expect(providers.channels()).toEqual(['telegram', 'email']);
    expect((await providers.list(7)).map((dto) => dto.channel)).toEqual(['telegram', 'email']);
  });

  it('a second provider for the same channel replaces the first', async () => {
    const providers = new ChannelProviders().register(provider('telegram', false)).register(provider('telegram', true));
    expect(providers.channels()).toEqual(['telegram']);
    expect((await providers.list(7))[0].available).toBe(true);
    expect(providers.providerOf('telegram')).toBeDefined();
    expect(providers.providerOf('slack')).toBeUndefined();
  });

  it('a channel that says it is not listed (an experimental one turned off) is left out of the list but still reachable by name', async () => {
    const hidden: ConversationChannelProvider = { ...provider('signal'), listed: () => false };
    const shown: ConversationChannelProvider = { ...provider('matrix'), listed: () => true };
    const providers = new ChannelProviders().register(provider('telegram')).register(hidden).register(shown);
    expect((await providers.list(7)).map((dto) => dto.channel)).toEqual(['telegram', 'matrix']);
    expect(providers.providerOf('signal')).toBe(hidden);
  });

  it('`listed` is asked for the caller: an experimental channel turned off stays listed for the person who still holds a link on it (async answers too)', async () => {
    const holders = new Set([7]);
    const experimental: ConversationChannelProvider = { ...provider('signal'), listed: async (userId) => holders.has(userId) };
    const providers = new ChannelProviders().register(provider('telegram')).register(experimental);
    expect((await providers.list(7)).map((dto) => dto.channel)).toEqual(['telegram', 'signal']);
    expect((await providers.list(8)).map((dto) => dto.channel)).toEqual(['telegram']);
  });
});
