/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import type { Type } from '@nestjs/common';
import type { FilePort, HttpClient } from '../core/connectors/core/cjs';
import type { GatewaySocket } from '../core/connectors/discord/cjs';
import type { SignalTransport, SocketOptions } from '../core/connectors/signal/cjs';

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
 * A Discord application and its bot (lot C9.3; on the Gateway since 2026-12-26): POLLED (`DiscordFleet`), not a webhook. The application id (a snowflake) is the instance.
 * People write to the bot in direct messages, which only its Gateway connection carries: on Discord's side the application's « Interactions Endpoint URL » must stay EMPTY (an
 * address there turns the Gateway's buttons off) and each person must share a server with the bot (Discord refuses a direct message otherwise).
 */
export interface DiscordInstanceSpec {
  channel: 'discord';
  /** The application id (a snowflake, 17 to 20 digits): the connector's instance. */
  instance: string;
  /** The bot token, read by reference (`discord.botToken`). */
  botToken: InboundSecretRef;
  /** A public name shown on the linking screen (the bot's), or null. */
  label?: string | null;
  /**
   * The app opens SALONS (channels of a person's own server: `DiscordSalons`). Default false: nothing said in a server is even asked of Discord. True: the line also carries what is
   * written in the servers the bot is in, any server and any author; the module keeps what the salon's own person writes, and drops the rest without a word.
   */
  salons?: boolean;
  /**
   * The bot is this person's own (an app's user id): nobody else is known through it nor written to, whatever link there is. Absent = the operator's, for everybody who links. An
   * app that gives people their own bots makes their links itself (`ConversationInboundOptions.discordCodes: false`).
   */
  ownerUserId?: number;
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

/**
 * The dedicated Signal account (lot C9.6, EXPERIMENTAL and UNOFFICIAL: Signal has no bot API, the account speaks through a `signal-cli` daemon the HOST runs, and
 * Signal's terms may get its number banned — `connectors/ts/signal/README.md`). POLLED (`SignalFleet`), not a webhook. The instance is a LABEL the host chooses
 * (`hub1`, the connector's `isInstanceLabel`: never a phone number); the account's number and its ACI are SECRETS read by reference. This spec carries NO socket
 * path, no trust option and no network address: where the daemon listens is SERVER configuration (`SignalHostSource`), never something an administrator can
 * change through the app's API (else the hub could be aimed at any local socket); a spec that names one anyway is not read for it.
 */
export interface SignalInstanceSpec {
  channel: 'signal';
  /** The host's label for the account (`[A-Za-z0-9_.:-]{1,64}`, never 7 digits in a row): the connector's instance, part of every update reference. */
  instance: string;
  /** The dedicated account's number (E.164), read by reference (`signal.account`): sent to the daemon, never shown, traced or logged. */
  account: InboundSecretRef;
  /** The account's ACI (a UUID), read by reference (`signal.selfUuid`). */
  selfUuid: InboundSecretRef;
  /**
   * The operator's EXPLICIT acknowledgement that this access is unofficial and may get the number banned (the connector's `acceptUnofficialRisk`). The second of
   * the two keys: it must be exactly `true`, and the host key (`SignalHostConfig.allowExperimental`) must be too, else the instance is not built.
   */
  acknowledgeUnofficialRisk: boolean;
  /** A public name shown on the linking screen (never the number unless the operator chooses to write it there), or null. */
  label?: string | null;
}

/**
 * Where the `signal-cli` daemon listens and whether this host allows the experimental channel at all — SERVER configuration the app reads from its environment
 * (never from a request body or a row an administrator edits through the API), re-read at every build of a Signal connector.
 */
export interface SignalHostConfig {
  /** The host's key: the module builds NO Signal connector unless this is exactly `true` (the connector registry's `allowExperimental: ['signal']`). */
  allowExperimental: boolean;
  /** `unix:/absolute/path` (the connector's `parseSignalEndpoint`: TCP loopback stays refused, no option turns it on), or null = none configured. */
  endpoint: string | null;
  /** The user the daemon's socket (and its folder) may belong to besides the hub's own (`SocketTrust.trustedOwnerUid`); null / absent = the hub's own user only. */
  trustedOwnerUid?: number | null;
  /** The group that may write to the socket (`SocketTrust.trustedGid`); null / absent = nobody besides the owner. */
  trustedGid?: number | null;
  /** Least time between two sends of the account (ms; the connector refuses less than 250 and defaults to 1000: a client that bursts is what Signal limits); null / absent = the default. */
  sendSpacingMs?: number | null;
  /**
   * How the daemon was started (`--receive-mode`): `manual` (the hub's DEFAULT and what the daemon should run: ONLY the poll line subscribes, every send line is `receives: false`, so
   * no message is ever read by a line nobody drains) or `on-connection` (the daemon pushes to every connected line). Absent / null = `manual`. signal-cli's own default is `on-start`:
   * against a daemon left in it (or in `on-connection`) `manual` still works, each message possibly reaching the poll line twice (absorbed by the replay de-duplication). Any other value
   * makes Signal unable to run (`BAD_RECEIVE_MODE`, the value never echoed). Server configuration, like the socket.
   */
  receiveMode?: string | null;
  /**
   * `multi` (default: the daemon was started WITHOUT `-a`, every request names its account and the poll line subscribes to the configured account only — verified on signal-cli 0.14.11
   * without an account) or `single` (started with `-a <number>`: no `account` parameter; the daemon's account is checked against the configured one in what it receives, a foreign
   * notification is dropped, `ACCOUNT_MISMATCH` shows and the sends stop — NOT TRIED on a real daemon). Any other value: `BAD_ACCOUNT_MODE`.
   */
  accountMode?: string | null;
}

/** The app's reader of `SignalHostConfig` (`inbound.signal`): a class the module instantiates, called at every build of a Signal connector. */
export interface SignalHostSource {
  read(): Promise<SignalHostConfig>;
}

/** Opens the line to the daemon (default `connectSignalTransport`: a Unix socket, rights checked at every connection). A spec injects an in-process fake. */
export interface SignalTransportFactory {
  /** `options` = the host's trust rules (`trustedOwnerUid`, `trustedGid`) and the line's receive mode (`receiveMode`, `receives`, `subscribeAccount`); a factory may ignore what it does not model. */
  connect(endpoint: string, options: SocketOptions): SignalTransport & { close?(): void };
}

/** Opens the socket of a line to Discord's Gateway (default: Node's own `WebSocket`, `wss` to a Discord host only: the connector builds the address). A spec injects an in-process fake. */
export interface DiscordSocketFactory {
  open(url: string): GatewaySocket;
}

/** The Graph API version the module speaks when the spec names none. A versioned call to an expired version is upgraded by Meta to the oldest one still served; to confirm at each deployment. */
export const WHATSAPP_API_VERSION = 'v23.0';

export type InboundInstanceSpec = SlackInstanceSpec | EmailInstanceSpec | DiscordInstanceSpec | MatrixInstanceSpec | WhatsAppInstanceSpec | SignalInstanceSpec;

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
  /** The HTTP client of Discord's API (default: `discordHttpClient()`: https to `discord.com` and Discord's two file hosts only, network guard, spacing through `throttledFetch`). Specs inject a fake. */
  discordHttp?: Type<HttpClient>;
  /** How the line to Discord's Gateway is opened (default: Node's `WebSocket`). Specs inject an in-process fake Gateway. */
  discordSocket?: Type<DiscordSocketFactory>;
  /**
   * Whether people link their Discord account with a code (default true). False: the app makes the links (`ConversationLinkService`, each bot having its owner); Discord has no
   * entry in `/me/channels`, gives no code, and what looks like one is a message like any other.
   */
  discordCodes?: boolean;
  /**
   * The app's door to the bytes of a delivery's attachments (`RenderAttachment.ref`), for the channels whose connector uploads files (Discord). Without it a text goes
   * alone (`ATTACHMENTS_SKIPPED`). The class may be the one given to `telegram.files`.
   */
  files?: Type<FilePort>;
  /** The HTTP client of WhatsApp's Cloud API (default: `whatsappHttpClient()`: https to `graph.facebook.com` only, network guard, spacing through `throttledFetch`). Specs inject a fake. */
  whatsappHttp?: Type<HttpClient>;
  /**
   * Lot C9.6 (EXPERIMENTAL, off unless given): the app's `SignalHostSource`. Without it NO Signal connector is ever built or registered (the connector registry is
   * not told `allowExperimental: ['signal']`); with it, an instance still needs the source's `allowExperimental: true` AND the spec's `acknowledgeUnofficialRisk: true`.
   */
  signal?: Type<SignalHostSource>;
  /** Lot C9.6: how the line to the daemon is opened (default: the connector's socket transport). Specs inject an in-process fake daemon. */
  signalTransport?: Type<SignalTransportFactory>;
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
  /** Signal (lot C9.6): the poll lease of the account, and the wait of a worker that does not hold it. */
  signalLeaseMs: number;
  signalIdleMs: number;
  /** Discord (2026-12-26): the lease of an application's Gateway connection, and the wait of a worker that does not hold it. */
  discordLeaseMs: number;
  discordIdleMs: number;
  /** Discord: people link their account with a code (`ConversationInboundOptions.discordCodes`). */
  discordCodes: boolean;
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
  /** Signal poll lease (lot C9.6): taken again at each poll, renewed before each update; must outlast a long poll (20 s) and one handler (30 s). */
  signalLeaseMs: 120_000,
  /** How long a worker that does not hold a Signal account's lease waits before asking again. */
  signalIdleMs: 30_000,
  /** Discord's Gateway lease: taken again at each poll, renewed before each update; must outlast a long poll (20 s) and one handler (30 s). */
  discordLeaseMs: 120_000,
  /** How long a worker that does not hold a Discord application's lease waits before asking again. */
  discordIdleMs: 30_000,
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
    signalLeaseMs: INBOUND_DEFAULTS.signalLeaseMs,
    signalIdleMs: INBOUND_DEFAULTS.signalIdleMs,
    discordLeaseMs: INBOUND_DEFAULTS.discordLeaseMs,
    discordIdleMs: INBOUND_DEFAULTS.discordIdleMs,
    discordCodes: options.discordCodes !== false,
  };
}

export const CONVERSATION_INBOUND_OPTIONS = Symbol('CONVERSATION_INBOUND_OPTIONS');
/** The app's `InboundInstanceSource`, when it gave one. */
export const CONVERSATION_INBOUND_SOURCE = Symbol('CONVERSATION_INBOUND_SOURCE');
/** The `HttpClient` Slack's connectors speak through. */
export const CONVERSATION_SLACK_HTTP = Symbol('CONVERSATION_SLACK_HTTP');
/** The `HttpClient` Discord's connectors speak through. */
export const CONVERSATION_DISCORD_HTTP = Symbol('CONVERSATION_DISCORD_HTTP');
/** How the line to Discord's Gateway is opened. */
export const CONVERSATION_DISCORD_SOCKET = Symbol('CONVERSATION_DISCORD_SOCKET');
/** The app's `FilePort` of the webhook and polled channels, or null (`inbound.files`). */
export const CONVERSATION_INBOUND_FILES = Symbol('CONVERSATION_INBOUND_FILES');
/** The `HttpClient` WhatsApp's connectors speak through. */
export const CONVERSATION_WHATSAPP_HTTP = Symbol('CONVERSATION_WHATSAPP_HTTP');
/** The app's `SignalHostSource`, when it gave one (lot C9.6): null = no Signal at all. */
export const CONVERSATION_SIGNAL_HOST = Symbol('CONVERSATION_SIGNAL_HOST');
/** How the line to a Signal daemon is opened (lot C9.6). */
export const CONVERSATION_SIGNAL_TRANSPORT = Symbol('CONVERSATION_SIGNAL_TRANSPORT');
