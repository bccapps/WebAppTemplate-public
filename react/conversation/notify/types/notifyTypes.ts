/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Shapes exchanged with the `notify` routes of `nest/conversation` (README, « Endpoints exposés »): preferences, Web Push, the in-app box. Mirrors the back DTOs; no logic here.

import type { ConversationText, ConversationTicketDto } from '../../types/conversationTypes';

export type NotifyChannelName = 'webpush' | 'email' | 'webhook';
export type NoticeCategory = 'security' | 'approval' | 'info';

export interface ConversationNotifyChannelDto {
  channel: NotifyChannelName;
  /** The person's own switch. */
  enabled: boolean;
  /** An administrator turned it off: the person cannot turn it on. */
  adminDisabled: boolean;
  /** Configured and linked: able to send. */
  ready: boolean;
  /** Why it is not ready (`NOT_LINKED`…), or null. */
  notReadyCode: string | null;
}

/** How a notice shows while the app is open: a toast, or a native notification of the browser (when it permits; the toast otherwise). */
export type InappDisplay = 'toast' | 'browser';

/** Each category to the channel kinds it may use (an absent category is not routed). */
export interface NotifyRouting {
  security?: string[];
  approval?: string[];
  info?: string[];
}

export interface ConversationNotifyPrefsDto {
  quietHours: { start: string; end: string } | null;
  timezone: string;
  criticalBypass: boolean;
  /** null = every channel of the person. */
  routing: NotifyRouting | null;
  inappDisplay: InappDisplay;
  channels: ConversationNotifyChannelDto[];
}

/** What `PUT /me/prefs` takes: only the fields present change; `quietHours: null` clears the window. */
export interface NotifyPrefsPatch {
  quietHours?: { start: string; end: string } | null;
  timezone?: string;
  criticalBypass?: boolean;
  routing?: NotifyRouting | null;
  inappDisplay?: InappDisplay;
  channels?: Partial<Record<NotifyChannelName, boolean>>;
}

export interface ConversationWebPushDto {
  available: boolean;
  /** The VAPID public key for `pushManager.subscribe`, or null when the channel is not available. */
  publicKey: string | null;
  subscriptions: number;
}

/** What a browser gives (`PushSubscription.toJSON()`) as the route takes it. */
export interface WebPushSubscribeBody {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  userAgent?: string;
}

export interface ConversationNoticeDto {
  id: string;
  noticeType: string;
  source: string;
  category: NoticeCategory;
  priority: 'normal' | 'critical';
  title: ConversationText;
  body: ConversationText | null;
  /** A RELATIVE path of the app, or null. */
  url: string | null;
  data: Record<string, string | number | boolean> | null;
  createdAt: number;
  read: boolean;
}

export interface ConversationNoticeListDto {
  notices: ConversationNoticeDto[];
  unread: number;
}

/** `GET /me/inbox`: the open questions (with the `tickets` family), the unread notices (question entries left out then) and their count. */
export interface ConversationInboxDto {
  tickets: ConversationTicketDto[];
  notices: ConversationNoticeDto[];
  unread: number;
}

/** The notice type of a question's box entry: the question itself is shown instead (modal, list). */
export const QUESTION_NOTICE_TYPE = 'conversation.question';

/** The error codes of the routes (each has a label `conversation.notify.error.<code>`) and the ones the browser side adds. */
export const NOTIFY_ERROR_CODES = ['INVALID_INPUT', 'NOT_FOUND', 'CHANNEL_UNAVAILABLE', 'ADMIN_DISABLED', 'LIMIT_REACHED', 'INTERNAL', 'PERMISSION_DENIED', 'SUBSCRIBE_FAILED', 'UNSUPPORTED'] as const;
export type NotifyErrorCode = (typeof NOTIFY_ERROR_CODES)[number] | 'UNKNOWN';

export interface NotifyApiError {
  code: NotifyErrorCode;
  status: number;
  /** `details.field` of an `INVALID_INPUT`, or null. */
  field: string | null;
}
