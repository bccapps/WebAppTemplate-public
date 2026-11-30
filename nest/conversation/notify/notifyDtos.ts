/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import type { Scalar, Text } from '../core/types';
import type { ConversationTicketDto } from '../tickets/ticketDto';

/** One entry of the in-app box, as the routes answer it. `title` and `body` are the core's `Text`: the front words them. */
export interface ConversationNoticeDto {
  id: string;
  noticeType: string;
  source: string;
  category: 'security' | 'approval' | 'info';
  priority: 'normal' | 'critical';
  title: Text;
  body: Text | null;
  /** A RELATIVE path of the app, or null. */
  url: string | null;
  data: Record<string, Scalar> | null;
  createdAt: number;
  /** The person read (acknowledged) it. */
  read: boolean;
}

export interface ConversationNoticeListDto {
  notices: ConversationNoticeDto[];
  unread: number;
}

/** One channel in `GET /me/prefs`. */
export interface ConversationNotifyChannelDto {
  channel: 'webpush' | 'email' | 'webhook';
  /** The person's own switch. */
  enabled: boolean;
  /** An administrator turned it off: the person cannot turn it on. */
  adminDisabled: boolean;
  /** Configured and linked: able to send. */
  ready: boolean;
  /** Why it is not ready (`NOT_CONFIGURED`, `NOT_LINKED`), when it is not. */
  notReadyCode: string | null;
}

export interface ConversationNotifyPrefsDto {
  quietHours: { start: string; end: string } | null;
  timezone: string;
  criticalBypass: boolean;
  /** Each category to the channel kinds it may use; null = every channel of the person. */
  routing: { security?: string[]; approval?: string[]; info?: string[] } | null;
  /** How a notice shows while the app is open: `toast`, or `browser` (a native notification when the browser permits it). */
  inappDisplay: 'toast' | 'browser';
  channels: ConversationNotifyChannelDto[];
}

/** `GET /me/inbox`: the person's open questions (the `tickets` family on; `[]` otherwise), unread notices (newest first, at most 100) and their count. */
export interface ConversationInboxDto {
  tickets: ConversationTicketDto[];
  notices: ConversationNoticeDto[];
  unread: number;
}

export interface ConversationWebPushDto {
  /** The channel is configured: a browser can subscribe. */
  available: boolean;
  /** The VAPID public key for `pushManager.subscribe`, or null when not available. */
  publicKey: string | null;
  /** How many of the person's browsers are subscribed. */
  subscriptions: number;
}
