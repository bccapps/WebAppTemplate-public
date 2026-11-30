/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import type { Type } from '@nestjs/common';
import type { EmailSender } from '../core/connectors/email/cjs';
import type { ConversationHumanSession } from '../tickets/ticketPorts';
import { NOTIFY_DEFAULTS } from './notifyConstants';

/** Extension tokens of the notification lot. */
export const CONVERSATION_NOTIFY_OPTIONS = Symbol('CONVERSATION_NOTIFY_OPTIONS');
/** The outbound e-mail port (`EmailSender` of the e-mail connector): default, `common`'s `EmailService` through `NotifyEmailSender`; an app may bind its own class. */
export const CONVERSATION_NOTIFY_EMAIL_SENDER = Symbol('CONVERSATION_NOTIFY_EMAIL_SENDER');

/** The e-mail port: positional like `EmailService.sendEmail(to, subject, html, options)`. */
export type ConversationNotifyEmailSender = EmailSender;

/** Web Push: the VAPID pair is read BY REFERENCE (the private half is never stored, copied nor traced by the module). */
export interface ConversationNotifyWebPushOptions {
  /** The VAPID public key (base64url, uncompressed point of 65 bytes): public, handed to the browsers (`GET /me/webpush`). Reuse the pair the subscriptions were made with. */
  publicKey: string;
  /** Reference of the private half in the app's secret store (`ConversationSecretStore.reveal(ref, ownerUserId, 'webpush.vapid')`). */
  secretRef: string;
  /** Owner of that secret: `null` (default) = the operator's. Exact match: a number never reaches an operator's secret. */
  secretOwnerUserId?: number | null;
  /** The VAPID `sub` claim: a `mailto:` address or an `https:` URL of whoever operates the app. */
  contact: string;
  /** Push hosts besides the defaults of the connector (`host.example` or `*.example`). */
  pushHosts?: string[];
  /** How long a push service keeps an undelivered message, seconds. */
  ttlSeconds?: number;
  /** DEVELOPMENT ONLY: accept `http://localhost` as `baseUrl`. */
  allowLocalDevOrigin?: boolean;
}

export interface ConversationNotifyEmailOptions {
  /** The sending domain (lower case, two labels or more): the domain of the minted Message-IDs. */
  messageIdDomain: string;
  /** The subject when a notice has no title of its own (translated by the app). */
  fallbackSubject: string;
  subjectPrefix?: string;
  /** Account of the connector (`[A-Za-z0-9_.-]`, 64 at most); default `mail`. */
  instance?: string;
  /** A sender class of the app (default: `common`'s `EmailService`). */
  sender?: Type<ConversationNotifyEmailSender>;
}

export interface ConversationNotifyWebhookOptions {
  /** Register the webhook channel (one connector instance per trust level: `user`, `admin`). Default false. */
  enabled: boolean;
}

export interface ConversationNotifyQuotaOptions {
  /** A person's external deliveries per hour, per group (approvals; info and security). */
  userPerHour?: number;
  /** The whole app's external deliveries per hour. */
  appPerHour?: number;
  /** The absolute ceiling of a person's external deliveries per hour: holds even a `critical` notice. */
  criticalPerHour?: number;
}

/** `ConversationModule.forRoot({ notify })`. Every key is optional but the channels you want; a notifier without channels still fills the in-app box. */
export interface ConversationNotifyOptions {
  /** The app's name: the default title of a push. */
  appName?: string;
  /** The app's origin (`https://app.example.org`): put in front of the relative links of a notice; the only absolute link a push keeps. */
  baseUrl?: string;
  webpush?: ConversationNotifyWebPushOptions;
  email?: ConversationNotifyEmailOptions;
  webhook?: ConversationNotifyWebhookOptions;
  quota?: ConversationNotifyQuotaOptions;
  /** Days a box entry is kept (1 to 3650). */
  noticeRetentionDays?: number;
  /** Newest entries kept per person (10 to 1000). */
  maxNoticesPerUser?: number;
  /** Web Push subscriptions per person (1 to 50). */
  maxSubscriptionsPerUser?: number;
  /** Templates of the translation keys a notice's `Text` uses, in `lang` (`{name}` placeholders): the core translates nothing itself. */
  translations?: (lang: string) => Record<string, string> | undefined;
}

/** `routes.notify` as an app gives it (`true` = the defaults). */
export interface ConversationNotifyRoutesOptions {
  /** The human-session rule (default `StandardHumanSession`); one rule for every route family: the same class as the other families' when several are on. */
  humanSession?: Type<ConversationHumanSession>;
}

export interface ResolvedNotifyOptions {
  appName: string;
  baseUrl: string | undefined;
  webpush: ConversationNotifyWebPushOptions | null;
  email: ConversationNotifyEmailOptions | null;
  webhook: boolean;
  quota: { userPerHour: number; appPerHour: number; criticalPerHour: number };
  noticeRetentionDays: number;
  maxNoticesPerUser: number;
  maxSubscriptionsPerUser: number;
  translations: ((lang: string) => Record<string, string> | undefined) | undefined;
}

function bounded(value: number | undefined, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}

/** The options once defaults and bounds are applied (a value out of its bounds falls back to the default: never a start-up failure for a cap). */
export function resolveNotifyOptions(options: ConversationNotifyOptions = {}): ResolvedNotifyOptions {
  const { quota } = options;
  return {
    appName: options.appName?.trim() || 'App',
    baseUrl: options.baseUrl,
    webpush: options.webpush ?? null,
    email: options.email ?? null,
    webhook: options.webhook?.enabled === true,
    quota: {
      userPerHour: bounded(quota?.userPerHour, 1, 10_000, NOTIFY_DEFAULTS.userPerHour),
      appPerHour: bounded(quota?.appPerHour, 1, 1_000_000, NOTIFY_DEFAULTS.appPerHour),
      criticalPerHour: bounded(quota?.criticalPerHour, 1, 10_000, NOTIFY_DEFAULTS.criticalPerHour),
    },
    noticeRetentionDays: bounded(options.noticeRetentionDays, 1, 3650, NOTIFY_DEFAULTS.noticeRetentionDays),
    maxNoticesPerUser: bounded(options.maxNoticesPerUser, 10, 1000, NOTIFY_DEFAULTS.maxNoticesPerUser),
    maxSubscriptionsPerUser: bounded(options.maxSubscriptionsPerUser, 1, 50, NOTIFY_DEFAULTS.maxSubscriptionsPerUser),
    translations: options.translations,
  };
}
