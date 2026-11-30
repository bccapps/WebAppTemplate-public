/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Injectable } from '@nestjs/common';
import type { ConversationChannelDto } from './channelDtos';

/** A channel that shows up in `GET /me/channels`: the Telegram lot registers its own, a later lot (email, web push, messaging) its own. */
export interface ConversationChannelProvider {
  readonly channel: string;
  describe(userId: number): Promise<ConversationChannelDto>;
}

/** The channels the module can describe, in registration order. */
@Injectable()
export class ChannelProviders {
  private readonly providers: ConversationChannelProvider[] = [];

  /** Adds a provider (one per channel: a second one for the same channel replaces the first). */
  register(provider: ConversationChannelProvider): this {
    const at = this.providers.findIndex((known) => known.channel === provider.channel);
    if (at >= 0) this.providers[at] = provider;
    else this.providers.push(provider);
    return this;
  }

  channels(): string[] {
    return this.providers.map((provider) => provider.channel);
  }

  /** Every channel as `userId` sees it. */
  async list(userId: number): Promise<ConversationChannelDto[]> {
    return Promise.all(this.providers.map((provider) => provider.describe(userId)));
  }

  providerOf(channel: string): ConversationChannelProvider | undefined {
    return this.providers.find((provider) => provider.channel === channel);
  }
}
