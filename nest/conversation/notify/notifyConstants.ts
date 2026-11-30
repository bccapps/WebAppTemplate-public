/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import type { ConversationSecretKind } from '../ports';

/** The external channels of the notifier (the in-app box is not one: it is always written). A `conv_user_channel` row is named by the same words. */
export const NOTIFY_CHANNELS = ['webpush', 'email', 'webhook'] as const;
export type NotifyChannel = (typeof NOTIFY_CHANNELS)[number];

export const isNotifyChannel = (value: unknown): value is NotifyChannel => typeof value === 'string' && (NOTIFY_CHANNELS as readonly string[]).includes(value);

/**
 * The categories no preference or quiet hour may silence: the core's delivery rules (`planDelivery`) never skip them for quiet hours, and `enforceNeverMuted` keeps it so.
 * The hourly caps are NOT the core's to apply to `security`: the core caps it with `info` (group and app limits), so the notifier lets a `security` notice through those two
 * caps while the person's total of the hour is within `criticalPerHour` (`enforceNeverMuted`); `approval` keeps its own per-group cap.
 */
export const NEVER_MUTED_CATEGORIES: readonly string[] = ['approval', 'security'];

/** The connector instances of `webpush` and `email` (one account each). */
export const NOTIFY_WEBPUSH_INSTANCE = 'push';
export const NOTIFY_EMAIL_INSTANCE = 'mail';

/** Connector instances of the webhook channel: one per trust level (an administrator's targets may be private or `http`, a user's never). */
export const WEBHOOK_INSTANCES = { user: 'user', admin: 'admin' } as const;

/**
 * The purpose of a webhook signing key in the app's secret store (`ConversationSecretStore.reveal(ref, owner, kind)`). Not yet a member of
 * `CONVERSATION_SECRET_KINDS` (see `NotifySecretReader`): typed as the port's kind so the store port can be called with it.
 */
export const NOTIFY_WEBHOOK_SECRET_KIND = 'webhook.signingKey' as unknown as ConversationSecretKind;

export const NOTIFY_DEFAULTS = {
  /** Box entries older than this are purged. */
  noticeRetentionDays: 90,
  /** Newest entries kept per person (older ones are pruned when a new one is stored). */
  maxNoticesPerUser: 200,
  /** External deliveries per person and hour, per group (approvals; info and security). */
  userPerHour: 30,
  /** External deliveries of the whole app per hour. */
  appPerHour: 1000,
  /** Absolute ceiling of a person's external deliveries per hour, `critical` ones included. */
  criticalPerHour: 60,
  /** Web Push subscriptions kept per person (browsers and devices). */
  maxSubscriptionsPerUser: 10,
} as const;

export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;

export const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** True for an IANA time zone name this runtime knows. */
export function isTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** Minute of the day (0 to 1439) of `nowMs` in `timeZone`; undefined when the zone is unknown (the core then never applies quiet hours). */
export function localMinuteOf(nowMs: number, timeZone: string): number | undefined {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(nowMs));
    const hour = Number(parts.find((part) => part.type === 'hour')?.value);
    const minute = Number(parts.find((part) => part.type === 'minute')?.value);
    return Number.isInteger(hour) && Number.isInteger(minute) ? hour * 60 + minute : undefined;
  } catch {
    return undefined;
  }
}
