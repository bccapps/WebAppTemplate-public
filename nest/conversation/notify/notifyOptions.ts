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

/** Where the VAPID pair is now: its public key and the REFERENCE of its private half in the app's secret store. */
export interface VapidKeyCoordinates {
  /** The VAPID public key (base64url, uncompressed point of 65 bytes): public, handed to the browsers (`GET /me/webpush`). */
  publicKey: string;
  /** Reference of the private half (`ConversationSecretStore.reveal(ref, ownerUserId, 'webpush.vapid')`). */
  secretRef: string;
  /** Owner of that secret: `null` (default) = the operator's. Exact match: a number never reaches an operator's secret. */
  secretOwnerUserId?: number | null;
  /**
   * The VAPID `sub` of the pushes signed with this pair, read with it from the app's settings (`operatorVapidContact`): wins over the static
   * `webpush.contact`, so a real operator address replaces a placeholder (Apple's push service may refuse a reserved domain such as `.invalid`).
   */
  contact?: string;
}

const CONTACT_URI = /^(mailto:[^\s@:/]+@[^\s@:/]+\.[^\s@:/]+|https:\/\/[^\s/@]+(\/\S*)?)$/;
const BARE_ADDRESS = /^[^\s@:/]+@[^\s@:/]+\.[^\s@:/]+$/;

/**
 * The first usable VAPID contact among `candidates` (settings values, in order of preference): a `mailto:` address or an `https:` URL as
 * is, a bare e-mail address as `mailto:`; `undefined` when none (the static `webpush.contact` then serves). E.g.
 * `operatorVapidContact(config.get('interaction_vapidSubject'), config.get('common_email_fromAddress'))`, the resolution `interaction` had.
 */
export function operatorVapidContact(...candidates: readonly unknown[]): string | undefined {
  for (const candidate of candidates) {
    const value = typeof candidate === 'string' ? candidate.trim() : '';
    if (CONTACT_URI.test(value)) return value;
    if (BARE_ADDRESS.test(value)) return `mailto:${value}`;
  }
  return undefined;
}

/**
 * The app's VAPID pair, read each time it is needed (the public key handed to a browser, a push signed): for an app that keeps its pair in its own store
 * (AgentHub creates it on first use), so the module signs with the very pair the browsers subscribed with. `null` = no pair (yet): Web Push is unavailable.
 * Built by Nest in the module's scope (its dependencies come from the `imports` option). Never returns the private key itself, only its reference.
 */
export interface ConversationVapidKeySource {
  current(): Promise<VapidKeyCoordinates | null>;
}

/** The VAPID key source of the module (`notify.webpush.keys`, else the static `publicKey` / `secretRef` of the options). */
export const CONVERSATION_VAPID_KEYS = Symbol('CONVERSATION_VAPID_KEYS');

/**
 * Web Push: the VAPID pair is read BY REFERENCE (the private half is never stored, copied nor traced by the module). Give EITHER `keys` (a source the module asks each
 * time) OR the static `publicKey` + `secretRef` (+ `secretOwnerUserId`); one of the two is required (a start-up error otherwise). Reuse the pair the subscriptions were made with.
 */
export interface ConversationNotifyWebPushOptions {
  /** Static form: the VAPID public key (base64url, uncompressed point of 65 bytes). */
  publicKey?: string;
  /** Static form: reference of the private half in the app's secret store (`ConversationSecretStore.reveal(ref, ownerUserId, 'webpush.vapid')`). */
  secretRef?: string;
  /** Static form: owner of that secret: `null` (default) = the operator's. Exact match: a number never reaches an operator's secret. */
  secretOwnerUserId?: number | null;
  /** Dynamic form: a class of the app that answers the pair's coordinates each time (`ConversationVapidKeySource`); wins over the static form. */
  keys?: Type<ConversationVapidKeySource>;
  /** The VAPID `sub` claim: a `mailto:` address or an `https:` URL of whoever operates the app. */
  contact: string;
  /** Push hosts besides the defaults of the connector (`host.example` or `*.example`). */
  pushHosts?: string[];
  /** How long a push service keeps an undelivered message, seconds. */
  ttlSeconds?: number;
  /** DEVELOPMENT ONLY: accept `http://localhost` as `baseUrl`. */
  allowLocalDevOrigin?: boolean;
}

/** The static key source: the pair the options name (or none when Web Push is not configured). */
export class StaticVapidKeys implements ConversationVapidKeySource {
  constructor(private readonly webpush: ConversationNotifyWebPushOptions | null) {}

  async current(): Promise<VapidKeyCoordinates | null> {
    const config = this.webpush;
    if (config === null || typeof config.publicKey !== 'string' || typeof config.secretRef !== 'string') return null;
    return { publicKey: config.publicKey, secretRef: config.secretRef, secretOwnerUserId: config.secretOwnerUserId ?? null };
  }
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
  const { quota, webpush } = options;
  if (webpush !== undefined && webpush.keys === undefined && (typeof webpush.publicKey !== 'string' || typeof webpush.secretRef !== 'string')) {
    throw new Error('conversation notify.webpush: give `keys` (a VAPID key source) or both `publicKey` and `secretRef`');
  }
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
