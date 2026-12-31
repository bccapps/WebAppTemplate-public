/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The door to the app's salons: whose a channel is (nobody's on any doubt), who a Discord user is on this bot, a host that fails never reaching the line.
import { describe, expect, it } from '@jest/globals';
import { userRawId } from '../core/connectors/discord/cjs';
import type { ConvChannelLinkEntity } from '../entities/ConvChannelLinkEntity';
import { ConversationKeyService } from '../host/ConversationKeyService';
import type { ConversationLinkService } from '../links/ConversationLinkService';
import type { ConversationDirectory } from '../ports';
import { MemoryLog, useTestKeyEnv } from '../testing/conversationHarness';
import { DISCORD_APP, DISCORD_FRIEND, DISCORD_OTHER_SALON, DISCORD_SALON, DISCORD_SERVER, DISCORD_USER, DISCORD_VOICE_ROOM, FakeSalonsHost, FakeVoiceSalonsHost } from '../testing/discordGateway.testkit';
import { DiscordSalons, isSalonAddress, type DiscordSalonsHost } from './DiscordSalons';
import type { InboundInstances } from './InboundInstances';

const ALICE = 7;

function build(owner?: number) {
  useTestKeyEnv();
  const keys = new ConversationKeyService();
  const log = new MemoryLog();
  const world = { inactive: new Set<number>(), down: false };
  const hers = keys.refHasher().ref('discord', userRawId(DISCORD_USER));
  const links = {
    linkOfSender: async (channel: string, instance: string, ref: string) => {
      if (world.down) throw new Error('database down');
      return channel === 'discord' && instance === DISCORD_APP && ref === hers ? ({ userId: ALICE } as ConvChannelLinkEntity) : null;
    },
  } as unknown as ConversationLinkService;
  const directory: ConversationDirectory = { isActive: async (userId) => !world.inactive.has(userId), isAdmin: async () => false };
  const instances = { get: (_channel: string, instance: string) => (instance === DISCORD_APP ? { ownerUserId: owner } : undefined) } as unknown as InboundInstances;
  return { salons: new DiscordSalons(links, keys, directory, log, instances), log, world };
}

const settled = () => new Promise<void>((resolve) => setImmediate(resolve));

describe('DiscordSalons', () => {
  it('tells a channel from a person: a bare id, never `user:<id>` nor anything else', () => {
    expect([DISCORD_SALON, `user:${DISCORD_USER}`, '', '123', `${DISCORD_SALON} `, `${DISCORD_SALON}:1`].map(isSalonAddress)).toEqual([true, false, false, false, false, false]);
  });

  it('a salon is the person\'s the host names; nobody\'s without a host, once it is removed, or for an address that is no channel (the host is not even asked)', async () => {
    const { salons } = build();
    expect(await salons.ownerOf(DISCORD_APP, DISCORD_SALON)).toBeNull();
    const host = new FakeSalonsHost();
    const remove = salons.register(host);
    expect(await salons.ownerOf(DISCORD_APP, DISCORD_SALON)).toBe(ALICE);
    expect(await salons.ownerOf(DISCORD_APP, DISCORD_OTHER_SALON)).toBe(8);
    expect(await salons.ownerOf(DISCORD_APP, '100000000000000099')).toBeNull();
    const asked = host.asked;
    expect(await salons.ownerOf(DISCORD_APP, `user:${DISCORD_USER}`)).toBeNull();
    expect(host.asked).toBe(asked);
    remove();
    expect(await salons.ownerOf(DISCORD_APP, DISCORD_SALON)).toBeNull();
  });

  it('fails closed: a host that throws, or answers no user, leaves the salon nobody\'s; the failure is a violation by code, never its message nor the channel', async () => {
    const { salons, log } = build();
    const host = new FakeSalonsHost();
    salons.register(host);
    host.ownerOf = async () => { throw new Error(`boom ${DISCORD_SALON}`); };
    expect(await salons.ownerOf(DISCORD_APP, DISCORD_SALON)).toBeNull();
    expect(log.records).toEqual([{ check: 'conversation.discord.salons', outcome: 'violation', fields: { instance: DISCORD_APP, code: 'HOST_FAILED', call: 'ownerOf' } }]);
    for (const odd of [undefined, '7', Number.NaN, 7.5]) {
      host.ownerOf = async () => odd as unknown as number;
      expect(await salons.ownerOf(DISCORD_APP, DISCORD_SALON)).toBeNull();
    }
  });

  it('a Discord user is the person who linked it on THIS bot, while her account is active; a read that fails is told, never taken for nobody', async () => {
    const { salons, world } = build();
    expect(await salons.userOf(DISCORD_APP, DISCORD_USER)).toBe(ALICE);
    expect(await salons.userOf('100000000000000099', DISCORD_USER)).toBeNull();
    expect(await salons.userOf(DISCORD_APP, DISCORD_FRIEND)).toBeNull();
    expect(await salons.userOf(DISCORD_APP, `user:${DISCORD_USER}`)).toBeNull();
    world.inactive.add(ALICE);
    expect(await salons.userOf(DISCORD_APP, DISCORD_USER)).toBeNull();
    // Whose link it is stays known: « inactive » is not « nobody ».
    expect(await salons.linkedAs(DISCORD_APP, DISCORD_USER)).toBe(ALICE);
    expect(await salons.linkedAs(DISCORD_APP, DISCORD_FRIEND)).toBeNull();
    world.down = true;
    await expect(salons.linkedAs(DISCORD_APP, DISCORD_USER)).rejects.toThrow('database down');
    await expect(salons.userOf(DISCORD_APP, DISCORD_USER)).rejects.toThrow('database down');
  });

  it('on a bot that is somebody\'s own, only its owner is known: a link of anybody else is nobody', async () => {
    expect(await build(ALICE).salons.linkedAs(DISCORD_APP, DISCORD_USER)).toBe(ALICE);
    const { salons } = build(8);
    expect(await salons.linkedAs(DISCORD_APP, DISCORD_USER)).toBeNull();
    expect(await salons.userOf(DISCORD_APP, DISCORD_USER)).toBeNull();
  });

  it('asks for voice only once a host hears it, and tells the presences to those that do', async () => {
    const { salons, log } = build();
    salons.register(new FakeSalonsHost());
    expect(salons.hearsVoice()).toBe(false);
    const host = new FakeVoiceSalonsHost();
    const remove = salons.register(host);
    expect(salons.hearsVoice()).toBe(true);
    const presence = { server: DISCORD_SERVER, user: DISCORD_USER, channel: DISCORD_VOICE_ROOM };
    salons.voice(DISCORD_APP, presence);
    await settled();
    expect(host.told).toEqual([['voice', DISCORD_APP, presence]]);
    expect(log.of('conversation.discord.salons')).toEqual([]);
    remove();
    expect(salons.hearsVoice()).toBe(false);
  });

  it('tells the host what changes, what is read and what is not; one that throws or rejects stops nothing, and the next host still hears', async () => {
    const { salons, log } = build();
    const failing: DiscordSalonsHost = {
      ownerOf: async () => null,
      changed: () => { throw new Error('boom'); },
      reading: (() => Promise.reject(new Error('boom'))) as unknown as DiscordSalonsHost['reading'],
      unread: () => { throw new Error('boom'); },
    };
    const host = new FakeSalonsHost();
    salons.register(failing);
    salons.register(host);
    salons.changed(DISCORD_APP, { kind: 'present', server: DISCORD_SERVER, owner: null });
    salons.reading(DISCORD_APP, { content: false });
    salons.unread(DISCORD_APP, DISCORD_SALON);
    expect(host.told).toEqual([['changed', DISCORD_APP, { kind: 'present', server: DISCORD_SERVER, owner: null }], ['reading', DISCORD_APP, { content: false }], ['unread', DISCORD_APP, DISCORD_SALON]]);
    await settled();
    expect(log.records.filter((trace) => trace.outcome === 'violation').map((trace) => trace.fields.call).sort()).toEqual(['changed', 'reading', 'unread']);
    expect(log.records.filter((trace) => trace.outcome === 'ok').map((trace) => trace.fields)).toEqual([{ instance: DISCORD_APP, code: 'CONTENT_NOT_READ' }]);
    expect(JSON.stringify(log.records)).not.toMatch(new RegExp(`boom|${DISCORD_SALON}|${DISCORD_SERVER}`));
  });
});
