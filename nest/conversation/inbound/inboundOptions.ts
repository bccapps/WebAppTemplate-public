/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import type { Type } from '@nestjs/common';
import type { HttpClient } from '../core/connectors/core/cjs';

/** Where the app keeps one secret: a reference its store opens (`ConversationSecretStore.reveal`), and its exact owner (`null` = the operator's). */
export interface InboundSecretRef {
  ref: string;
  ownerUserId: number | null;
}

/**
 * A Slack app installed in one workspace (lot C9.2): the workspace id is the instance (`T…`, or `E…`), the routes are
 * `/api/v1/conversation/raw-webhooks/slack/<teamId>/{events,interactivity,commands}`. Messages are read in direct messages only (N4 arbitration).
 */
export interface SlackInstanceSpec {
  channel: 'slack';
  /** The workspace id (`T…` / `E…`): the connector's instance, the webhook path's second segment. */
  instance: string;
  /** The app id (`A…`): a payload of another app is ignored. */
  appId?: string | null;
  /** The bot token (`xoxb-…`), read by reference (`slack.botToken`). */
  botToken: InboundSecretRef;
  /** The signing secret, read by reference (`slack.signingSecret`). */
  signingSecret: InboundSecretRef;
  /** A public name shown on the linking screen (the workspace's name), or null. */
  label?: string | null;
}

/**
 * An inbound mailbox (lot C9.1): a relay posts each received mail, signed with the shared key, to
 * `/api/v1/conversation/raw-webhooks/email/<instance>` (the generic schema of the e-mail connector, `HmacInboundAdapter`). The instance is the mailbox's
 * public name; a reply to a mail the notifier sent from the SAME instance finds its conversation again (the notifier's `notify.email.instance`).
 */
export interface EmailInstanceSpec {
  channel: 'email';
  /** `[A-Za-z0-9_.-]{1,64}`: the mailbox's public name, the webhook path's second segment. */
  instance: string;
  /** The HMAC key shared with the relay (32 bytes or more), read by reference (`email.inboundKey`). */
  inboundKey: InboundSecretRef;
  /** The public address people write to (the linking screen shows it), or null. */
  address?: string | null;
  label?: string | null;
}

/**
 * A Discord application (lot C9.3): its application id (a snowflake) is the instance, its « Interactions Endpoint URL » is
 * `/api/v1/conversation/raw-webhooks/discord/<applicationId>` (HTTP interactions only, no Gateway: slash commands typed in a direct message with the bot,
 * and button presses). Every interaction is verified with the application's public key (Ed25519) before anything is read.
 */
export interface DiscordInstanceSpec {
  channel: 'discord';
  /** The application id (a snowflake, 17 to 20 digits): the connector's instance, the webhook path's second segment. */
  instance: string;
  /** The bot token, read by reference (`discord.botToken`). */
  botToken: InboundSecretRef;
  /** The application's public key (64 hex characters), read by reference (`discord.publicKey`): not a secret, kept with the token. */
  publicKey: InboundSecretRef;
  /** A public name shown on the linking screen (the bot's), or null. */
  label?: string | null;
  /** The language of the ephemeral answers when an interaction names none (an ignored one carries no `locale`): `en` (default) or `fr`. */
  lang?: string | null;
}

/**
 * The bot account of a Matrix homeserver (lot C9.4): POLLED (`/sync`, `MatrixFleet`), not a webhook. The instance is the account without its `@`
 * (`vxbot:example.org` for `@vxbot:example.org`: the connector's own instance), so the account's id is `@<instance>`. People write to it in unencrypted direct
 * rooms. The homeserver is a URL the operator typed: the connector speaks through the framework's guarded client only (no client is injected), and
 * `allowPrivate` — one setting for the whole instance — is the only way to a private address or plain `http`.
 */
export interface MatrixInstanceSpec {
  channel: 'matrix';
  /** `<localpart>:<server>` of the bot account (`[a-z0-9._-]{1,64}:<server>`, 64 characters at most): the connector's instance. */
  instance: string;
  /** The homeserver's base URL: `https`, no credentials, no path, no query (`https://matrix.example.org`, a port allowed). */
  homeserver: string;
  /** The bot account's access token, read by reference (`matrix.accessToken`). */
  accessToken: InboundSecretRef;
  /**
   * Server names a person may invite the bot from (`example.org`, `example.org:8448`). Absent or empty = ONLY the bot's own server: never the whole
   * federation (the connector's `allowedServers` absent means everyone; this module never leaves it absent).
   */
  allowedServers?: readonly string[] | null;
  /** A homeserver on a private network, or plain `http` (administrator mode of the framework's guard). Default false. */
  allowPrivate?: boolean;
  /** The account's name shown on the linking screen (default: the account id), or null. */
  label?: string | null;
  /** The language of the sentences the bot posts when it refuses a room (`en` default, or `fr`). */
  lang?: string | null;
}

/**
 * A WhatsApp business number on Meta's Cloud API (lot C9.5): the `phone_number_id` is the instance (digits, NOT the number people dial), the callback URL
 * `/api/v1/conversation/raw-webhooks/whatsapp/<phoneNumberId>` takes both Meta's `GET` handshake (the verify token, constant time) and the signed `POST`
 * notifications (`X-Hub-Signature-256` over the raw bytes, the app secret). Only the official Cloud API is spoken to, at `graph.facebook.com` (a fixed host). A
 * free message goes out only within 24 hours of the person's last message (the host records it: `WhatsAppWindows`); outside it nothing is sent (`OUTSIDE_WINDOW`:
 * no template in this lot). A person's phone number is personal data: it is the link's address, never shown, traced or logged.
 */
export interface WhatsAppInstanceSpec {
  channel: 'whatsapp';
  /** The `phone_number_id` of the business number (`\d{5,20}`): the connector's instance, the webhook path's second segment. */
  instance: string;
  /** The system user's access token, read by reference (`whatsapp.accessToken`). */
  accessToken: InboundSecretRef;
  /** The Meta app's secret, read by reference (`whatsapp.appSecret`): verifies every notification. */
  appSecret: InboundSecretRef;
  /** The verify token typed in Meta's webhook configuration, read by reference (`whatsapp.verifyToken`): different from the app secret. */
  verifyToken: InboundSecretRef;
  /** The Graph API version in the URL (`v23.0`); absent = `WHATSAPP_API_VERSION` (the host chooses: versions expire, the connector invents none). */
  apiVersion?: string | null;
  /** The number people write to, as they dial it (`+15550000099`: shown on the linking screen, public), or null. */
  address?: string | null;
  /** A public name shown on the linking screen (the business's), or null. */
  label?: string | null;
}

/** The Graph API version the module speaks when the spec names none. A versioned call to an expired version is upgraded by Meta to the oldest one still served; to confirm at each deployment. */
export const WHATSAPP_API_VERSION = 'v23.0';

export type InboundInstanceSpec = SlackInstanceSpec | EmailInstanceSpec | DiscordInstanceSpec | MatrixInstanceSpec | WhatsAppInstanceSpec;

/** The app's list of webhook instances, read at start-up and again every `reconcileMs` (and on `InboundInstances.sync()`). */
export interface InboundInstanceSource {
  list(): Promise<InboundInstanceSpec[]>;
}

/** The webhook channels part of `ConversationModule.forRoot` options (lots C9.1, C9.2, C9.3); every key is optional. */
export interface ConversationInboundOptions {
  /** The app's instances. Without it nothing is received (every webhook gets the uniform refusal). */
  instances?: Type<InboundInstanceSource>;
  /** The HTTP client of Slack's API (default: `slackHttpClient()`: https to `slack.com` only, network guard, spacing through `throttledFetch`). Specs inject a fake. */
  slackHttp?: Type<HttpClient>;
  /** The HTTP client of Discord's API (default: `discordHttpClient()`: https to `discord.com` only, network guard, spacing through `throttledFetch`). Specs inject a fake. */
  discordHttp?: Type<HttpClient>;
  /** The HTTP client of WhatsApp's Cloud API (default: `whatsappHttpClient()`: https to `graph.facebook.com` only, network guard, spacing through `throttledFetch`). Specs inject a fake. */
  whatsappHttp?: Type<HttpClient>;
  /**
   * The domain of the Message-IDs an inbound mail may reply to (`isOwnMessageId`): default the notifier's `notify.email.messageIdDomain`, which minted the
   * Message-IDs of the mails people answer. Required when the notifier has no e-mail.
   */
  emailMessageIdDomain?: string;
  /**
   * Ignore a mail whose relay did not say `authentication.dmarc: pass` (default true, fail closed: README of the e-mail connector, « Obligation du relais »).
   * `false` is only for a relay that cannot give a verdict; the app must then never act on the address alone.
   */
  requireSenderAuth?: boolean;
  /** Most webhook calls answered per minute and client address, per route (default 300; a positive integer, else `forRoot` throws). */
  perMinute?: number;
}

/** The options once defaults are applied. */
export interface InboundRuntimeOptions {
  emailMessageIdDomain: string | null;
  requireSenderAuth: boolean;
  reconcileMs: number;
  /** Longest an app handler may take for one update before the next one runs. */
  handlerTimeoutMs: number;
  /** Most updates of one instance waiting for the handlers (beyond, a webhook is answered `503`: the sender retries later). */
  maxQueued: number;
  /** Most webhook calls a minute per client address and route (the controller's `@Throttle`, `inboundControllerOf`). */
  perMinute: number;
  /** Lot C9.5: most unsigned `GET` handshakes a minute PER INSTANCE, whoever calls (beyond, the uniform refusal without any check): the verify token cannot be guessed by many addresses at once. */
  handshakePerMinute: number;
  /** Matrix (lot C9.4): the poll lease of an account, and the wait of a worker that does not hold it. */
  matrixLeaseMs: number;
  matrixIdleMs: number;
}

export const INBOUND_DEFAULTS = Object.freeze({
  reconcileMs: 30_000,
  handlerTimeoutMs: 30_000,
  maxQueued: 200,
  perMinute: 300,
  handshakePerMinute: 30,
  /** Matrix poll lease (lot C9.4): renewed after each poll and before each update; must outlast a long poll (25 s + room reads) and one handler (30 s). */
  matrixLeaseMs: 120_000,
  /** How long a worker that does not hold a Matrix account's lease waits before asking again. */
  matrixIdleMs: 30_000,
});

/** The webhook budget a minute (`perMinute`, default 300); anything but a positive integer is a setup error, thrown at `forRoot`. */
export function inboundPerMinuteOf(options: ConversationInboundOptions = {}): number {
  const perMinute = options.perMinute ?? INBOUND_DEFAULTS.perMinute;
  if (!Number.isSafeInteger(perMinute) || perMinute < 1) throw new Error('ConversationModule: inbound.perMinute must be a positive integer');
  return perMinute;
}

export function resolveInboundOptions(options: ConversationInboundOptions = {}, notifyEmailDomain: string | undefined = undefined): InboundRuntimeOptions {
  return {
    emailMessageIdDomain: options.emailMessageIdDomain ?? notifyEmailDomain ?? null,
    requireSenderAuth: options.requireSenderAuth !== false,
    reconcileMs: INBOUND_DEFAULTS.reconcileMs,
    handlerTimeoutMs: INBOUND_DEFAULTS.handlerTimeoutMs,
    maxQueued: INBOUND_DEFAULTS.maxQueued,
    perMinute: inboundPerMinuteOf(options),
    handshakePerMinute: INBOUND_DEFAULTS.handshakePerMinute,
    matrixLeaseMs: INBOUND_DEFAULTS.matrixLeaseMs,
    matrixIdleMs: INBOUND_DEFAULTS.matrixIdleMs,
  };
}

export const CONVERSATION_INBOUND_OPTIONS = Symbol('CONVERSATION_INBOUND_OPTIONS');
/** The app's `InboundInstanceSource`, when it gave one. */
export const CONVERSATION_INBOUND_SOURCE = Symbol('CONVERSATION_INBOUND_SOURCE');
/** The `HttpClient` Slack's connectors speak through. */
export const CONVERSATION_SLACK_HTTP = Symbol('CONVERSATION_SLACK_HTTP');
/** The `HttpClient` Discord's connectors speak through. */
export const CONVERSATION_DISCORD_HTTP = Symbol('CONVERSATION_DISCORD_HTTP');
/** The `HttpClient` WhatsApp's connectors speak through. */
export const CONVERSATION_WHATSAPP_HTTP = Symbol('CONVERSATION_WHATSAPP_HTTP');
