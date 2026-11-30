/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Shapes exchanged with the `notify` routes of `nest/conversation` (README, « Endpoints exposés »): preferences, Web Push, the in-app box. Mirrors the back DTOs; no logic here.

import type { ConversationText } from '../../types/conversationTypes';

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

export interface ConversationNotifyPrefsDto {
  quietHours: { start: string; end: string } | null;
  timezone: string;
  criticalBypass: boolean;
  channels: ConversationNotifyChannelDto[];
}

/** What `PUT /me/prefs` takes: only the fields present change; `quietHours: null` clears the window. */
export interface NotifyPrefsPatch {
  quietHours?: { start: string; end: string } | null;
  timezone?: string;
  criticalBypass?: boolean;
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

/** The error codes of the routes (each has a label `conversation.notify.error.<code>`) and the ones the browser side adds. */
export const NOTIFY_ERROR_CODES = ['INVALID_INPUT', 'NOT_FOUND', 'CHANNEL_UNAVAILABLE', 'ADMIN_DISABLED', 'LIMIT_REACHED', 'INTERNAL', 'PERMISSION_DENIED', 'SUBSCRIBE_FAILED', 'UNSUPPORTED'] as const;
export type NotifyErrorCode = (typeof NOTIFY_ERROR_CODES)[number] | 'UNKNOWN';

export interface NotifyApiError {
  code: NotifyErrorCode;
  status: number;
  /** `details.field` of an `INVALID_INPUT`, or null. */
  field: string | null;
}
