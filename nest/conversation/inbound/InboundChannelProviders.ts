/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Injectable } from '@nestjs/common';
import type { ConversationChannelBotDto, ConversationChannelDto, ConversationLinkCodeDto } from '../channels/channelDtos';
import type { ConversationChannelProvider } from '../channels/ChannelProviders';
import { ConversationChannelError } from '../channels/channelErrors';
import { ConversationLinkService } from '../links/ConversationLinkService';
import type { InboundChannel } from './inboundConstants';
import { InboundInstances } from './InboundInstances';

/**
 * A channel linked by code in `GET /me/channels` (lots C9.1, C9.2, C9.3, C9.4, C9.5): the operator's running instances (a Slack workspace and its name, a Discord application
 * and its bot's name, an inbound mailbox and its address, a Matrix bot account — its name, else its id, a WhatsApp business number — its name and the number people dial) and the caller's links on that channel; a code for one of those instances only (any other `instance` is the same `NOT_FOUND`). No personal
 * instance exists for these channels: every instance is the operator's.
 */
abstract class InboundChannelProvider implements ConversationChannelProvider {
  abstract readonly channel: InboundChannel;

  constructor(
    private readonly instances: InboundInstances,
    protected readonly links: ConversationLinkService,
  ) {}

  botsFor(): ConversationChannelBotDto[] {
    // `address` only when there is one (an inbound mailbox): never an empty slot that reads like a person's address.
    return this.instances.list(this.channel).map((running) => ({ instance: running.instance, scope: 'operator' as const, username: running.label, ...(running.address === null ? {} : { address: running.address }) }));
  }

  async describe(userId: number): Promise<ConversationChannelDto> {
    const bots = this.botsFor();
    const links = (await this.links.linksOf(userId, this.channel)).map((link) => ({ id: link.id, instance: link.instance, label: link.label, createdAt: link.createdAt }));
    return { channel: this.channel, available: bots.length > 0, bots, links };
  }

  async linkCode(userId: number, instance: string | undefined): Promise<ConversationLinkCodeDto> {
    const bots = this.botsFor();
    const bot = instance === undefined ? bots[0] : bots.find((candidate) => candidate.instance === instance);
    if (bot === undefined) throw new ConversationChannelError(instance === undefined ? 'CHANNEL_UNAVAILABLE' : 'NOT_FOUND');
    const issued = await this.links.issueCode(userId, this.channel, bot.instance);
    return { code: issued.code, expiresAt: issued.expiresAt, instance: bot.instance, username: bot.username, address: bot.address ?? null };
  }
}

@Injectable()
export class SlackChannelProvider extends InboundChannelProvider {
  readonly channel = 'slack' as const;

  constructor(instances: InboundInstances, links: ConversationLinkService) {
    super(instances, links);
  }
}

@Injectable()
export class EmailChannelProvider extends InboundChannelProvider {
  readonly channel = 'email' as const;

  constructor(instances: InboundInstances, links: ConversationLinkService) {
    super(instances, links);
  }
}

@Injectable()
export class DiscordChannelProvider extends InboundChannelProvider {
  readonly channel = 'discord' as const;

  constructor(instances: InboundInstances, links: ConversationLinkService) {
    super(instances, links);
  }
}

@Injectable()
export class MatrixChannelProvider extends InboundChannelProvider {
  readonly channel = 'matrix' as const;

  constructor(instances: InboundInstances, links: ConversationLinkService) {
    super(instances, links);
  }
}

@Injectable()
export class WhatsAppChannelProvider extends InboundChannelProvider {
  readonly channel = 'whatsapp' as const;

  constructor(instances: InboundInstances, links: ConversationLinkService) {
    super(instances, links);
  }
}

/**
 * Lot C9.6 (EXPERIMENTAL): the Signal account, listed in `GET /me/channels` while an instance RUNS (every key turned, the socket configured) — and, with none, ONLY to a person
 * who still holds a link on it (`available: false`, no bot, so no code is offered: `CHANNEL_UNAVAILABLE`), so she can see and remove it (her ACI is the link's address). With
 * no instance and no link the channel does not exist for her: no entry. Every other webhook channel is listed with `available: false` instead.
 */
@Injectable()
export class SignalChannelProvider extends InboundChannelProvider {
  readonly channel = 'signal' as const;

  constructor(instances: InboundInstances, links: ConversationLinkService) {
    super(instances, links);
  }

  /** Listed while an instance runs, or to a person who still holds a link. */
  async listed(userId: number): Promise<boolean> {
    return this.botsFor().length > 0 || (await this.links.linksOf(userId, this.channel)).length > 0;
  }
}
