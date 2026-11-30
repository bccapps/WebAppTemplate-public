/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable } from '@nestjs/common';
import type { DeliveryChannel } from '../core/types';
import { ConversationUserChannelError, ConversationUserChannels } from '../host/ConversationUserChannels';
import { CONVERSATION_DIRECTORY, type ConversationDirectory } from '../ports';
import { ConversationNotifyTargets, normalizeEmailAddress } from './ConversationNotifyTargets';
import { ConversationWebPush, type WebPushSubscriptionView } from './ConversationWebPush';
import { NOTIFY_CHANNELS, isNotifyChannel, type NotifyChannel } from './notifyConstants';
import { ConversationNotifyError } from './notifyErrors';
import { NotifyConnectors } from './NotifyConnectors';

/** What the notifier and the preferences screen both need to know of a person's external channels. Addresses are personal data: never traced. */
export interface ChannelState {
  /** The channels the app has a connector for, as the core's planner reads them (`enabled`, `adminDisabled`, `position`, `ready`, `notReadyCode`). */
  channels: DeliveryChannel[];
  subscriptions: WebPushSubscriptionView[];
  /** The verified address for e-mail, or null. */
  email: string | null;
  webhook: { address: string; secretRef: string | null } | null;
}

/**
 * A person's external channels: the switch (`conv_user_channel`: one row per channel, no row = off), and whether each is able to send (`ready`): a browser subscribed
 * (`webpush`), a VERIFIED address (`email`: the person's target, else the directory's verified one, never an unverified one), a webhook target. A channel the app has no
 * connector for is absent. `set` turns a switch: the person's own right, except a channel an administrator turned off (`ADMIN_DISABLED`, nothing written).
 */
@Injectable()
export class ConversationNotifyChannels {
  constructor(
    private readonly userChannels: ConversationUserChannels,
    private readonly webpush: ConversationWebPush,
    private readonly targets: ConversationNotifyTargets,
    private readonly connectors: NotifyConnectors,
    @Inject(CONVERSATION_DIRECTORY) private readonly directory: ConversationDirectory,
  ) {}

  async stateOf(userId: number): Promise<ChannelState> {
    const has = (kind: NotifyChannel): boolean => this.connectors.kinds.includes(kind);
    const subscriptions = has('webpush') ? await this.webpush.listFor(userId) : [];
    const email = has('email') ? await this.emailOf(userId) : null;
    const target = has('webhook') ? await this.targets.get(userId, 'webhook') : null;
    // A webhook target nobody verified is not a place to send to (the person's, or an import's, claim of a URL is not proof it is theirs).
    const webhook = target === null || !target.verified ? null : { address: target.address, secretRef: target.secretRef };
    const ready: Record<NotifyChannel, boolean> = { webpush: subscriptions.length > 0, email: email !== null, webhook: webhook !== null };
    const channels: DeliveryChannel[] = [];
    for (const kind of NOTIFY_CHANNELS) {
      if (!has(kind)) continue;
      const row = await this.userChannels.get(userId, kind);
      channels.push({ kind, enabled: row?.enabled ?? false, adminDisabled: row?.adminDisabled ?? false, position: row?.position ?? 0, ready: ready[kind], ...(ready[kind] ? {} : { notReadyCode: 'NOT_LINKED' }) });
    }
    return { channels, subscriptions, email, webhook };
  }

  /** The switches of a request body (`{ webpush: true }`), checked WHOLE before anything is written: every name a channel the app serves, every value a boolean. */
  switchesOf(channels: unknown): Array<[NotifyChannel, boolean]> {
    if (channels === undefined) return [];
    if (typeof channels !== 'object' || channels === null || Array.isArray(channels)) throw new ConversationNotifyError('INVALID_INPUT', 'channels');
    return Object.entries(channels as Record<string, unknown>).map(([channel, enabled]) => {
      if (!isNotifyChannel(channel) || !this.connectors.kinds.includes(channel) || typeof enabled !== 'boolean') throw new ConversationNotifyError('INVALID_INPUT', 'channels');
      return [channel, enabled];
    });
  }

  /**
   * Refuses, before anything is written, a switch-ON of a channel an administrator turned off (`ADMIN_DISABLED`): a body that mixes preferences and switches must not save the
   * preferences and then fail on the switch. (`set` still decides in one statement, so an administrator's switch-off that lands after this check is never undone either.)
   */
  async assertSwitchable(userId: number, switches: ReadonlyArray<[NotifyChannel, boolean]>): Promise<void> {
    for (const [channel, enabled] of switches) {
      if (enabled && (await this.userChannels.get(userId, channel))?.adminDisabled === true) throw new ConversationNotifyError('ADMIN_DISABLED');
    }
  }

  /** The person turns a channel on or off. `INVALID_INPUT` for a channel the app does not serve; `ADMIN_DISABLED` when an administrator turned it off. */
  async set(userId: number, channel: unknown, enabled: unknown): Promise<void> {
    if (!isNotifyChannel(channel) || !this.connectors.kinds.includes(channel) || typeof enabled !== 'boolean') throw new ConversationNotifyError('INVALID_INPUT', 'channels');
    try {
      await this.userChannels.setEnabled(userId, channel, enabled);
    } catch (error) {
      if (error instanceof ConversationUserChannelError && error.code === 'ADMIN_DISABLED') throw new ConversationNotifyError('ADMIN_DISABLED');
      throw error;
    }
  }

  private async emailOf(userId: number): Promise<string | null> {
    const target = await this.targets.get(userId, 'email');
    if (target !== null && target.verified) return target.address;
    return normalizeEmailAddress(await this.directory.verifiedEmailOf?.(userId));
  }
}
