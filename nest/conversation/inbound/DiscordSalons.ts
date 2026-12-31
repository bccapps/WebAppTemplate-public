/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable, Optional } from '@nestjs/common';
import { isSnowflake, parseAddress, userRawId, type ServerChange, type VoicePresence } from '../core/connectors/discord/cjs';
import { ConversationKeyService } from '../host/ConversationKeyService';
import { ConversationLinkService } from '../links/ConversationLinkService';
import { CONVERSATION_DIRECTORY, CONVERSATION_LOG, type ConversationDirectory, type ConversationLog } from '../ports';
import { InboundInstances } from './InboundInstances';

const DISCORD = 'discord';

/**
 * What an app that opens SALONS (channels of a person's own Discord server) tells the module and is told by it. The module keeps no table of them: which channel is whose is
 * the app's to say, and an app that says nothing has none.
 */
export interface DiscordSalonsHost {
  /** The person a salon was opened for (live or archived), or null: not one of the app's channels. */
  ownerOf(instance: string, salon: string): Promise<number | null>;
  /** A server or a salon changed: a hint, look again. Told by the process that reads the line. Not awaited, must not throw. */
  changed(instance: string, change: ServerChange): void;
  /** Whether what is written in the salons arrives with its text: told on the first poll of a line and each time it changes. */
  reading(instance: string, state: { content: boolean }): void;
  /**
   * Something was written in this salon of the app's, and it arrived without its text. By WHOM is not known (anyone who can write there), and it is told for each message, perhaps
   * twice for one: an app that answers does so rarely, and says nothing private.
   */
  unread(instance: string, salon: string): void;
  /**
   * Somebody other than the bot entered a voice channel of a server the bot is in, moved, or left (`channel: null`); any server, anybody: whose channel and who may be heard is the
   * app's to judge. Told by the process that reads the line. Not awaited, must not throw. Given by a host registered before the application is up (`onModuleInit`): a line asks
   * Discord for voice only then, when it is built.
   */
  voice?(instance: string, presence: VoicePresence): void;
}

/** A bare snowflake: a channel (a salon; for a press, the direct message's too), as opposed to `user:<id>`, a person. */
export function isSalonAddress(address: string): boolean {
  return parseAddress(address)?.kind === 'channel';
}

/**
 * The door between the module and the app's `DiscordSalonsHost`. It fails CLOSED: without a host, on an answer that is no user, or when the host throws, a salon is nobody's, so
 * nothing is read from it (`InboundUpdateRouter`) nor sent to it (`ConversationChannelDeliveries`). A host that throws never stops the line: the failure is traced by code.
 */
@Injectable()
export class DiscordSalons {
  private readonly hosts: DiscordSalonsHost[] = [];

  constructor(
    private readonly links: ConversationLinkService,
    private readonly keys: ConversationKeyService,
    @Inject(CONVERSATION_DIRECTORY) private readonly directory: ConversationDirectory,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
    /** Whose own each bot is. Absent: nobody's. */
    @Optional() private readonly instances?: InboundInstances,
  ) {}

  /** Adds the app's host; returns the function that removes it. */
  register(host: DiscordSalonsHost): () => void {
    this.hosts.push(host);
    return () => {
      const at = this.hosts.indexOf(host);
      if (at >= 0) this.hosts.splice(at, 1);
    };
  }

  /** The person `salon` was opened for, or null: anything that is not a channel of the app's, no host, or one that failed. */
  async ownerOf(instance: string, salon: string): Promise<number | null> {
    if (!isSalonAddress(salon)) return null;
    for (const host of [...this.hosts]) {
      try {
        const owner = await host.ownerOf(instance, salon);
        if (Number.isSafeInteger(owner)) return owner;
      } catch {
        this.failed(instance, 'ownerOf');
      }
    }
    return null;
  }

  /**
   * The hub user linked as this Discord user on this bot (keyed reference of the link), WHATEVER the state of their account, or null; on a bot that has an owner, the owner only. A
   * read that fails THROWS: a caller that acts on « nobody » (leaves a server) must not take a database that is down for an answer.
   */
  async linkedAs(instance: string, discordUserId: string): Promise<number | null> {
    if (!isSnowflake(discordUserId)) return null;
    const userId = (await this.links.linkOfSender(DISCORD, instance, this.keys.refHasher().ref(DISCORD, userRawId(discordUserId))))?.userId ?? null;
    const owner = this.instances?.get(DISCORD, instance)?.ownerUserId;
    return owner === undefined || owner === userId ? userId : null;
  }

  /**
   * The same, for an active account only. Null is « not to be trusted now », not « nobody »: an app's directory may answer « inactive » when it cannot read its accounts. Never leave
   * nor forget anything on it: `linkedAs`, then your own read of the account.
   */
  async userOf(instance: string, discordUserId: string): Promise<number | null> {
    const userId = await this.linkedAs(instance, discordUserId);
    return userId !== null && (await this.directory.isActive(userId)) ? userId : null;
  }

  changed(instance: string, change: ServerChange): void {
    this.tell(instance, 'changed', (host) => host.changed(instance, change));
  }

  reading(instance: string, state: { content: boolean }): void {
    this.log.trace('conversation.discord.salons', 'ok', { instance, code: state.content ? 'CONTENT_READ' : 'CONTENT_NOT_READ' });
    this.tell(instance, 'reading', (host) => host.reading(instance, state));
  }

  unread(instance: string, salon: string): void {
    this.tell(instance, 'unread', (host) => host.unread(instance, salon));
  }

  /** Whether a host hears voice presences: a line built then asks Discord for them. */
  hearsVoice(): boolean {
    return this.hosts.some((host) => host.voice !== undefined);
  }

  voice(instance: string, presence: VoicePresence): void {
    this.tell(instance, 'voice', (host) => host.voice?.(instance, presence));
  }

  /** Every host, now, each on its own: a throw (or the rejection of a host that answers a promise) is swallowed and traced. */
  private tell(instance: string, call: keyof DiscordSalonsHost, work: (host: DiscordSalonsHost) => void): void {
    for (const host of [...this.hosts]) void (async () => work(host))().catch(() => this.failed(instance, call));
  }

  private failed(instance: string, call: keyof DiscordSalonsHost): void {
    this.log.trace('conversation.discord.salons', 'violation', { instance, code: 'HOST_FAILED', call });
  }
}
