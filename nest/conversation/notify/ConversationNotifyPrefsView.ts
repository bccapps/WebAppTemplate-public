/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Injectable } from '@nestjs/common';
import { ConversationNotifyChannels } from './ConversationNotifyChannels';
import { ConversationNotifyPrefs } from './ConversationNotifyPrefs';
import { ConversationWebPush } from './ConversationWebPush';
import type { ConversationNotifyPrefsDto, ConversationWebPushDto } from './notifyDtos';
import { ConversationNotifyError } from './notifyErrors';

/** The preferences screen's two reads and its one write: the person's preferences and channel switches in one body, and the Web Push summary. Scoped to the caller's id. */
@Injectable()
export class ConversationNotifyPrefsView {
  constructor(
    private readonly prefs: ConversationNotifyPrefs,
    private readonly channels: ConversationNotifyChannels,
    private readonly webpush: ConversationWebPush,
  ) {}

  async read(userId: number): Promise<ConversationNotifyPrefsDto> {
    const [state, channelState] = await Promise.all([this.prefs.get(userId), this.channels.stateOf(userId)]);
    return {
      quietHours: state.quietHours,
      timezone: state.timezone,
      criticalBypass: state.criticalBypass,
      routing: state.routing,
      inappDisplay: state.inappDisplay,
      channels: channelState.channels.map((channel) => ({
        channel: channel.kind as ConversationNotifyPrefsDto['channels'][number]['channel'],
        enabled: channel.enabled,
        adminDisabled: channel.adminDisabled,
        ready: channel.ready,
        notReadyCode: channel.ready ? null : (channel.notReadyCode ?? null),
      })),
    };
  }

  /** Saves the preferences given (`quietHours`, `timezone`, `criticalBypass`, `routing`, `inappDisplay`) and the channel switches (`channels: { webpush: true }`); the body is checked whole before any write (shape of the switches, an administrator's switch-off, then the preferences' own validation, which runs before the preferences are written). */
  async update(userId: number, body: unknown): Promise<ConversationNotifyPrefsDto> {
    const input = typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
    if (input === null) throw new ConversationNotifyError('INVALID_INPUT');
    const { channels, ...prefs } = input;
    const switches = this.channels.switchesOf(channels);
    await this.channels.assertSwitchable(userId, switches);
    if (Object.keys(prefs).length > 0) await this.prefs.update(userId, prefs);
    for (const [channel, enabled] of switches) await this.channels.set(userId, channel, enabled);
    return this.read(userId);
  }

  async webpushOf(userId: number): Promise<ConversationWebPushDto> {
    const publicKey = await this.webpush.publicKey();
    return { available: publicKey !== null, publicKey, subscriptions: await this.webpush.count(userId) };
  }
}
