/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable, Optional, type OnApplicationShutdown } from '@nestjs/common';
import { LocaleService } from '../../common/services/LocaleService';
import { maskKnownSecrets, type Connector, type FilePort, type HttpClient } from '../core/connectors/core/cjs';
import { DiscordConnector, type DiscordGatewayOptions, type ServerChange, type VoiceAdapterCreator, type VoicePresence } from '../core/connectors/discord/cjs';
import { EmailConnector, HmacInboundAdapter, type EmailSender, type LinkSigner } from '../core/connectors/email/cjs';
import { MatrixConnector } from '../core/connectors/matrix/cjs';
import { SignalAccountGuard, SignalConnector, connectSignalTransport, parseSignalEndpoint, type SocketTrust } from '../core/connectors/signal/cjs';
import { SlackConnector } from '../core/connectors/slack/cjs';
import { WhatsAppConnector } from '../core/connectors/whatsapp/cjs';
import { ConversationConnectors } from '../host/ConversationConnectors';
import { ConversationSecrets } from '../host/ConversationSecrets';
import { NotifyKeys } from '../notify/NotifyKeys';
import { CONVERSATION_LOG, CONVERSATION_SECRET_KINDS, ConversationSecretError, type ConversationLog } from '../ports';
import { connectorTracerOf } from '../telegram/connectorTracer';
import { ClosableSignalTransport } from './ClosableSignalTransport';
import { isInboundChannel, isInstanceOf, traceChannel, type InboundChannel } from './inboundConstants';
import { matrixNoticesOf } from './matrixNotices';
import { SignalChallenges } from './SignalChallenges';
import { BAD_ACCOUNT_MODE, BAD_RECEIVE_MODE, signalAccountModeOf, signalLineOptionsOf, signalReceiveModeOf, type SignalAccountMode, type SignalLineRole, type SignalReceiveMode } from './signalHostOptions';
import {
  CONVERSATION_DISCORD_HTTP,
  CONVERSATION_DISCORD_SOCKET,
  CONVERSATION_INBOUND_FILES,
  CONVERSATION_INBOUND_OPTIONS,
  CONVERSATION_INBOUND_SOURCE,
  CONVERSATION_SIGNAL_HOST,
  CONVERSATION_SIGNAL_TRANSPORT,
  CONVERSATION_SLACK_HTTP,
  CONVERSATION_WHATSAPP_HTTP,
  WHATSAPP_API_VERSION,
  type DiscordInstanceSpec,
  type DiscordSocketFactory,
  type EmailInstanceSpec,
  type InboundInstanceSource,
  type InboundInstanceSpec,
  type InboundRuntimeOptions,
  type MatrixInstanceSpec,
  type SignalHostConfig,
  type SignalHostSource,
  type SignalInstanceSpec,
  type SignalTransportFactory,
  type SlackInstanceSpec,
  type WhatsAppInstanceSpec,
} from './inboundOptions';
import { WhatsAppWindows } from './whatsappWindows';

/** One webhook instance running in this process: its connector (holding its secrets privately) and its public facts. */
export interface InboundInstance {
  channel: InboundChannel;
  instance: string;
  connector: Connector;
  /** Public name (a workspace's), or null. */
  label: string | null;
  /** Public address to write to (an inbound mailbox; a Matrix bot's account id `@bot:server`; the business number people dial on WhatsApp), or null. */
  address: string | null;
  /**
   * Matrix only (lot C9.4): host ms when the SENDING connector's account was verified (`whoami`) as it was rebuilt on a new token reference, else absent. A shared
   * health that says « wrong account » and is older than this belongs to the previous token (`MatrixFleet.sendRefusal`).
   */
  verifiedAt?: number;
  /** Discord: the one person this bot serves (`DiscordInstanceSpec.ownerUserId`); absent = everybody who links. */
  ownerUserId?: number;
}

/** Whether an instance may know this person and write to her: it runs, and is not somebody else's own. */
export const serves = (running: Pick<InboundInstance, 'ownerUserId'> | undefined, userId: number): boolean => running !== undefined && (running.ownerUserId === undefined || running.ownerUserId === userId);

/** A connector built from a spec. */
interface BuiltInstance {
  connector: Connector;
  /** Signal (lot C9.6): the account's ACI (kept in memory for the press rule only, never exposed), the closer of the connector's line to the daemon and the account's guard. */
  signal?: SignalBuilt;
}

/**
 * What a Signal connector's build keeps: the ACI, the closer of its line, and the account guard (« the daemon speaks as ANOTHER account than the configured one », `single` mode). The
 * guard is made with the registered (sending) connector and handed to the polling connector of the same instance: a mismatch seen by the poll line stops the sends.
 */
interface SignalBuilt {
  selfUuid: string;
  close: () => void;
  guard: SignalAccountGuard;
}

/** The channels whose instances join the module's connector registry (deliveries to a person); an inbound mailbox only receives. */
const DELIVERING: ReadonlySet<InboundChannel> = new Set<InboundChannel>(['slack', 'discord', 'matrix', 'whatsapp', 'signal']);

/** A Matrix poll connector, or the code of why it could not be built (the account's token refused by the store, a malformed configuration). */
export type MatrixPollConnector = { ok: true; connector: MatrixConnector } | { ok: false; code: string };

/** A Signal poll connector with the way to close its own line to the daemon, or the code of why it could not be built (a key missing, a secret refused, a malformed configuration). */
export type SignalPollConnector = { ok: true; connector: SignalConnector; close: () => void } | { ok: false; code: string };

/** A Discord poll connector with the way to end its Gateway connection, or the code of why it could not be built (a secret refused, a malformed configuration). */
export type DiscordPollConnector = { ok: true; connector: DiscordConnector; close: () => void } | { ok: false; code: string };

/** What `status()` tells an administrator: a code, never a secret, a reference or a message. */
export interface InboundInstanceStatus {
  channel: InboundChannel;
  instance: string;
  state: 'ready' | 'error';
  code: string | null;
}

/** An inbound mailbox sends nothing (the notifier sends): its sender refuses. */
const NO_SENDER: EmailSender = { sendEmail: async () => ({ success: false, error: 'not configured' }) };
/** A notice has no button: an inbound mailbox signs no link. */
const NO_LINKS: LinkSigner = { linkFor: () => null, verify: () => ({ ok: false, code: 'LINK_BAD_BASE' }) };

/** The fingerprint of a spec: what makes a connector to rebuild (refs, owners, ids, public facts), never a secret value. */
const fingerprintOf = (spec: InboundInstanceSpec, host: SignalHostConfig | null): string => JSON.stringify({ spec, host });

const keyOf = (channel: string, instance: string): string => `${channel}:${instance}`;

/** The servers a person may invite a Matrix bot from: the list, else ONLY the bot's own server (its account's part after the first colon). Pure. */
export const matrixServersOf = (spec: Pick<MatrixInstanceSpec, 'instance' | 'allowedServers'>): string[] =>
  spec.allowedServers && spec.allowedServers.length > 0 ? [...spec.allowedServers] : [spec.instance.slice(spec.instance.indexOf(':') + 1)];

/** The code of a connector that could not be built: the store's or the setup's own word, never a message. */
const setupCodeOf = (error: unknown): string => (error instanceof ConversationSecretError || error instanceof InboundSetupError ? error.code : 'SETUP_FAILED');

/** Refusals another sync may lift (the store failed, not the spec). */
const TRANSIENT = new Set(['SECRET_UNREADABLE', 'SETUP_FAILED']);

/** The line to the daemon when the app gave no factory: the connector's reference transport (TCP never enabled). */
const DEFAULT_SIGNAL_TRANSPORTS: SignalTransportFactory = { connect: (endpoint, options) => connectSignalTransport(endpoint, options) };

/**
 * The daemon's endpoint, judged by the connector's own `parseSignalEndpoint` WITHOUT its `allowTcpLoopback` option (so `tcp:` is refused whatever the host writes): the
 * text as written is returned (the factory parses it again). `NO_ENDPOINT` when none is configured, `BAD_ENDPOINT` otherwise; the value is never echoed.
 */
export function signalEndpointOf(endpoint: unknown): string {
  if (typeof endpoint !== 'string' || endpoint === '') throw new InboundSetupError('NO_ENDPOINT');
  try {
    parseSignalEndpoint(endpoint);
  } catch {
    throw new InboundSetupError('BAD_ENDPOINT');
  }
  return endpoint;
}

/** The trust options of the host's configuration: integers of 0 or more, else `BAD_ENDPOINT` (a socket rule that cannot be read is no socket). Nothing is guessed. */
function signalTrustOf(host: SignalHostConfig): SocketTrust {
  const owner = host.trustedOwnerUid ?? undefined;
  const group = host.trustedGid ?? undefined;
  for (const value of [owner, group]) {
    if (value !== undefined && !(Number.isInteger(value) && value >= 0)) throw new InboundSetupError('BAD_ENDPOINT');
  }
  return { ...(owner === undefined ? {} : { trustedOwnerUid: owner }), ...(group === undefined ? {} : { trustedGid: group }) };
}

/** The daemon's `--receive-mode` of the host's configuration; an unknown word is `BAD_RECEIVE_MODE` (a mode that cannot be read is no mode: nothing is guessed). */
function signalReceiveModeSetting(host: SignalHostConfig): SignalReceiveMode {
  const mode = signalReceiveModeOf(host.receiveMode);
  if (mode === undefined) throw new InboundSetupError(BAD_RECEIVE_MODE);
  return mode;
}

/** `multi` or `single` of the host's configuration; an unknown word is `BAD_ACCOUNT_MODE`. */
function signalAccountModeSetting(host: SignalHostConfig): SignalAccountMode {
  const mode = signalAccountModeOf(host.accountMode);
  if (mode === undefined) throw new InboundSetupError(BAD_ACCOUNT_MODE);
  return mode;
}

class InboundSetupError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'InboundSetupError';
  }
}

/**
 * The webhook instances of the process (lots C9.1, C9.2, C9.3): the app's list (`inbound.instances`, read at start-up, every 30 s on EVERY process — a webhook
 * may reach any API process — and on `sync()`), each spec built into its connector with its secrets read BY REFERENCE through the secrets port at that
 * moment (`slack.botToken`, `slack.signingSecret`, `email.inboundKey`, `discord.botToken`: exact owner and purpose, fail closed) and
 * handed to the connector privately — never kept here, never traced. A Slack workspace, a Discord application, a Matrix bot account and a WhatsApp business number also join the module's connector
 * registry (deliveries to a person: `ConversationChannelDeliveries`); an inbound mailbox only receives (the notifier sends the mails people answer). A spec that fails (a secret refused, a malformed id) leaves no connector
 * behind: its webhooks get the uniform refusal and `status()` names the code. A changed spec (a rotated secret: a new reference) rebuilds the connector.
 */
@Injectable()
export class InboundInstances implements OnApplicationShutdown {
  private readonly running = new Map<string, { fingerprint: string; instance: InboundInstance; spec: InboundInstanceSpec; signal?: SignalBuilt }>();
  private readonly listeners = new Set<() => void>();
  private readonly failed = new Map<string, { fingerprint: string; status: InboundInstanceStatus }>();
  /** The token reference each Matrix instance was last built with (running or refused): a different one at the next build is a replaced token, whose account is checked. */
  private readonly tokenRefs = new Map<string, string>();
  private timer: NodeJS.Timeout | null = null;
  private syncing: Promise<void> | null = null;
  /** The pass that follows the one under way, when somebody asked for one meanwhile. */
  private nextSync: Promise<void> | null = null;
  /** The Discord connectors that hold a line in this process (`discordPollConnector`): a voice channel is joined through them. */
  private readonly discordLines = new Map<string, DiscordConnector>();

  constructor(
    private readonly secrets: ConversationSecrets,
    private readonly connectors: ConversationConnectors,
    private readonly keys: NotifyKeys,
    @Inject(CONVERSATION_INBOUND_OPTIONS) private readonly options: InboundRuntimeOptions,
    @Inject(CONVERSATION_SLACK_HTTP) private readonly slackHttp: HttpClient,
    @Inject(CONVERSATION_DISCORD_HTTP) private readonly discordHttp: HttpClient,
    @Inject(CONVERSATION_WHATSAPP_HTTP) private readonly whatsappHttp: HttpClient,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
    @Optional() @Inject(CONVERSATION_INBOUND_SOURCE) private readonly source: InboundInstanceSource | null,
    /** WhatsApp (lot C9.5): where each business number's connector reads the 24-hour window (the router notes each verified message in it). */
    private readonly windows: WhatsAppWindows,
    /** The sentences the hub posts itself on a channel (Matrix: a refused room), from the module's locales; absent: the keys themselves (a missing translation shows). */
    @Optional() private readonly locales?: LocaleService,
    /** Lot C9.6 (EXPERIMENTAL): where the Signal daemon listens and whether the host allows the channel (server configuration); absent = no Signal instance is ever built. */
    @Optional() @Inject(CONVERSATION_SIGNAL_HOST) private readonly signalHost?: SignalHostSource | null,
    /** Lot C9.6: how a line to the daemon is opened (default: the connector's socket transport; a spec gives an in-process fake). */
    @Optional() @Inject(CONVERSATION_SIGNAL_TRANSPORT) private readonly signalTransports?: SignalTransportFactory | null,
    /** Lot C9.6: the persistent captcha-challenge flag; absent = the guard stays in the connector object (the earlier behaviour). */
    @Optional() private readonly challenges?: SignalChallenges,
    /** How a line to Discord's Gateway is opened (default: Node's `WebSocket`; a spec gives an in-process fake). */
    @Optional() @Inject(CONVERSATION_DISCORD_SOCKET) private readonly discordSocket?: DiscordSocketFactory | null,
    /** The app's door to the files a delivery attaches (`inbound.files`); absent = a text goes alone. */
    @Optional() @Inject(CONVERSATION_INBOUND_FILES) private readonly files?: FilePort | null,
  ) {}

  /** Reads the list once, then again every `reconcileMs` on EVERY process, background or not (a webhook may reach any API process). */
  async start(): Promise<void> {
    if (this.source === null) return;
    await this.sync();
    if (this.timer !== null) return;
    this.timer = setInterval(() => void this.sync(), this.options.reconcileMs);
    this.timer.unref?.();
  }

  onApplicationShutdown(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  /**
   * Reads the app's list and applies it (new, changed, removed instances). One pass at a time; a list that fails changes nothing. Asked for during a pass, which may have read the
   * list before the caller changed it, one more follows (one for all who ask meanwhile): what is resolved here was read after the call.
   */
  async sync(): Promise<void> {
    if (this.source === null) return;
    if (this.syncing !== null) {
      this.nextSync ??= this.syncing.catch(() => undefined).then(() => {
        this.nextSync = null;
        return this.sync();
      });
      return this.nextSync;
    }
    this.syncing = this.apply().finally(() => {
      this.syncing = null;
    });
    return this.syncing;
  }

  /** Calls `listener` after every reading of the list that was applied (the Matrix fleet reconciles its poll loops with it). Returns the function that stops it. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /**
   * Lot C9.4 — a Matrix connector for POLLING `instance`, resuming from `since` (the stored `/sync` token): built from the running spec, its access token read
   * by reference again. Separate from the registered connector (which only sends, and never polls): a worker that takes the poll lease builds a fresh one from
   * what the previous owner stored, so a standby process never replays a stale token. `{ ok: false, code }` when the instance is not running or cannot be built.
   */
  async matrixPollConnector(instance: string, since: string | null): Promise<MatrixPollConnector> {
    const spec = this.running.get(keyOf('matrix', instance))?.spec;
    if (spec === undefined || spec.channel !== 'matrix') return { ok: false, code: 'NOT_RUNNING' };
    try {
      return { ok: true, connector: await this.matrix(spec, since) };
    } catch (error) {
      return { ok: false, code: setupCodeOf(error) };
    }
  }

  /**
   * Lot C9.6 — a Signal connector for POLLING `instance`: built from the running spec with its own line to the daemon (its own connection, so a worker that takes
   * the poll lease never reads what a previous owner's connection already delivered: the messages a daemon pushed to a connection are only on THAT connection), its
   * secrets read by reference again and BOTH keys judged again (the host's `allowExperimental` and the spec's acknowledgement: a switch turned off since stops it). Separate
   * from the registered connector (which only sends). `close` ends that line; the caller closes it when the lease is lost or the instance goes.
   */
  async signalPollConnector(instance: string): Promise<SignalPollConnector> {
    const spec = this.running.get(keyOf('signal', instance))?.spec;
    if (spec === undefined || spec.channel !== 'signal') return { ok: false, code: 'NOT_RUNNING' };
    try {
      const { connector, signal } = await this.signalBuilt(spec, await this.signalHostConfig(), 'poll', this.running.get(keyOf('signal', instance))?.signal?.guard);
      return { ok: true, connector: connector as SignalConnector, close: signal.close };
    } catch (error) {
      return { ok: false, code: setupCodeOf(error) };
    }
  }

  /**
   * A Discord connector for POLLING `instance` (2026-12-26): built from the running spec with its own Gateway connection, its bot token read by reference again, resuming at
   * `position` (what `gatewayPosition` gave the previous owner, stored by `DiscordFleet`; null, or one Discord no longer keeps = a new session). Separate from the registered
   * connector (which only sends): one process at a time holds a bot's connection, the one that has the poll lease. `close` ends the connection, its session still resumable.
   * With `salons` in the spec, the line also reads the servers the bot is in, `onChange` hears of their changes and `onVoice`, when given, of who is in their voice channels.
   */
  async discordPollConnector(instance: string, position: string | null, onChange?: (change: ServerChange) => void, onVoice?: (presence: VoicePresence) => void): Promise<DiscordPollConnector> {
    const spec = this.running.get(keyOf('discord', instance))?.spec;
    if (spec === undefined || spec.channel !== 'discord') return { ok: false, code: 'NOT_RUNNING' };
    try {
      const socket = this.discordSocket;
      const heard = { ...(onChange === undefined ? {} : { onChange }), ...(onVoice === undefined ? {} : { onVoice }) };
      const servers = spec.salons === true ? { servers: heard } : {};
      const connector = await this.discord(spec, { position, tracer: connectorTracerOf(this.log), ...(socket ? { socket: (url) => socket.open(url) } : {}), ...servers });
      this.discordLines.set(instance, connector);
      if (spec.salons === true && onVoice !== undefined) this.log.trace('conversation.discord.voice', 'ok', { instance, code: 'LISTENING' });
      return { ok: true, connector, close: () => this.closeDiscordLine(instance, connector) };
    } catch (error) {
      return { ok: false, code: setupCodeOf(error) };
    }
  }

  /**
   * What a voice library (@discordjs/voice) joins a voice channel of `server` with, on the line of `instance` held by THIS process; null without one (not running, held by
   * another process, no app that hears voice, a bad id).
   */
  voiceAdapter(instance: string, server: string): VoiceAdapterCreator | null {
    const adapter = this.discordLines.get(instance)?.voiceAdapter(server) ?? null;
    if (adapter === null) this.log.trace('conversation.discord.voice', 'info', { instance, code: 'NO_LINE' });
    return adapter;
  }

  private closeDiscordLine(instance: string, connector: DiscordConnector): void {
    if (this.discordLines.get(instance) === connector) this.discordLines.delete(instance);
    connector.closeGateway();
  }

  /** The ACI of a running Signal account (the press rule needs it to name the messages the hub sent), or null. Never shown, traced or returned by a route. */
  selfUuidOf(instance: string): string | null {
    return this.running.get(keyOf('signal', instance))?.signal?.selfUuid ?? null;
  }

  /** The running instance of `(channel, instance)`, or undefined. */
  get(channel: string, instance: string): InboundInstance | undefined {
    return this.running.get(keyOf(channel, instance))?.instance;
  }

  /** The running instances of a channel, in the list's order. */
  list(channel: InboundChannel): InboundInstance[] {
    return [...this.running.values()].map((entry) => entry.instance).filter((instance) => instance.channel === channel);
  }

  /** Every instance the list names: running (`ready`) or refused (`error` and its code). */
  status(): InboundInstanceStatus[] {
    const ready = [...this.running.values()].map(({ instance }) => ({ channel: instance.channel, instance: instance.instance, state: 'ready' as const, code: null }));
    return [...ready, ...[...this.failed.values()].map((entry) => entry.status)];
  }

  private async apply(): Promise<void> {
    let specs: InboundInstanceSpec[];
    try {
      specs = await (this.source as InboundInstanceSource).list();
    } catch {
      this.log.trace('conversation.channel.instances', 'info', { code: 'LIST_FAILED' });
      return;
    }
    const wanted = new Map<string, InboundInstanceSpec>();
    for (const spec of Array.isArray(specs) ? specs : []) {
      if (spec && isInboundChannel(spec.channel) && isInstanceOf(spec.channel, spec.instance)) wanted.set(keyOf(spec.channel, spec.instance), spec);
    }
    for (const key of [...this.running.keys(), ...this.failed.keys()]) {
      if (!wanted.has(key)) this.remove(key);
    }
    for (const key of [...this.tokenRefs.keys()]) {
      if (!wanted.has(key)) this.tokenRefs.delete(key);
    }
    for (const [key, spec] of wanted) await this.ensure(key, spec);
    for (const listener of [...this.listeners]) listener();
  }

  private async ensure(key: string, spec: InboundInstanceSpec): Promise<void> {
    // A Signal instance is judged on the host's configuration too (a switch turned off, a socket changed): it is part of what makes the connector to rebuild.
    const host = spec.channel === 'signal' ? await this.signalHostConfig() : null;
    const fingerprint = fingerprintOf(spec, host);
    if (this.running.get(key)?.fingerprint === fingerprint) return;
    const failed = this.failed.get(key);
    // A refusal that cannot change without a new spec (another owner, a malformed id) is not tried again; an unreadable store is (next sync).
    if (failed?.fingerprint === fingerprint && !TRANSIENT.has(failed.status.code ?? '')) return;
    try {
      // The previous entry (running or refused) stays until the new one is ready, and is swapped in the same step: the instance is never « not listed » in
      // between (the fleet forgets the stored token of an account the list no longer names, and the sender's account check below is a call that takes time).
      const { connector, signal } = await this.build(spec, host);
      const verifiedAt = await this.verifyReplacedAccount(key, spec, connector);
      this.remove(key);
      try {
        if (DELIVERING.has(spec.channel)) this.connectors.register(connector);
      } catch (error) {
        signal?.close();
        throw error;
      }
      // The public address people write to: an inbound mailbox's, a Matrix bot's account id (the one a person invites to a direct room).
      const address = spec.channel === 'email' || spec.channel === 'whatsapp' ? (spec.address ?? null) : spec.channel === 'matrix' ? `@${spec.instance}` : null;
      this.running.set(key, { fingerprint, spec, ...(signal === undefined ? {} : { signal }), instance: { channel: spec.channel, instance: spec.instance, connector, label: spec.label ?? null, address, ...(verifiedAt === null ? {} : { verifiedAt }), ...(spec.channel === 'discord' && spec.ownerUserId !== undefined ? { ownerUserId: spec.ownerUserId } : {}) } });
      traceChannel(this.log, spec.channel, 'inbound', 'info', { code: 'INSTANCE_READY', instance: spec.instance });
    } catch (error) {
      const code = setupCodeOf(error);
      this.remove(key);
      this.failed.set(key, { fingerprint, status: { channel: spec.channel, instance: spec.instance, state: 'error', code } });
      traceChannel(this.log, spec.channel, 'refused', 'info', { code: `INSTANCE_${code}`, instance: spec.instance });
    }
  }

  /**
   * Matrix only (RB3 L3): the sending connector never polls, so nothing else checks that a REPLACED token (a new reference on the same account and homeserver)
   * belongs to the configured account — the poller does, and says so in the shared health, but deliveries to existing links would meanwhile go out under the
   * wrong one. The first build of an instance (a start-up) costs no call: the poller's health guards it (`MatrixFleet.sendRefusal`). A token of another account
   * or a refused one leaves the instance in error (`ACCOUNT_MISMATCH`, `TOKEN_INVALID`: nothing is registered); any other failure (the homeserver is down) lets
   * the instance start unverified. Returns the host ms of a verification that passed, else null.
   */
  private async verifyReplacedAccount(key: string, spec: InboundInstanceSpec, connector: Connector): Promise<number | null> {
    if (spec.channel !== 'matrix' || !(connector instanceof MatrixConnector)) return null;
    const reference = `${spec.accessToken.ownerUserId ?? ''}|${spec.accessToken.ref}`;
    const previous = this.tokenRefs.get(key);
    this.tokenRefs.set(key, reference);
    if (previous === undefined || previous === reference) return null;
    const check = await connector.checkAccount();
    if (check.status === 'sent') return Date.now();
    if (check.code === 'ACCOUNT_MISMATCH' || check.code === 'TOKEN_INVALID') throw new InboundSetupError(check.code);
    return null;
  }

  private remove(key: string): void {
    const running = this.running.get(key);
    this.running.delete(key);
    this.failed.delete(key);
    if (running !== undefined && DELIVERING.has(running.instance.channel)) this.connectors.unregister(running.instance.channel, running.instance.instance);
    running?.signal?.close();
  }

  private async build(spec: InboundInstanceSpec, host: SignalHostConfig | null): Promise<BuiltInstance> {
    if (spec.channel === 'signal') return this.signalBuilt(spec, host as SignalHostConfig, 'send');
    if (spec.channel === 'slack') return { connector: await this.slack(spec) };
    if (spec.channel === 'discord') return { connector: await this.discord(spec) };
    if (spec.channel === 'matrix') return { connector: await this.matrix(spec, null) };
    if (spec.channel === 'whatsapp') return { connector: await this.whatsapp(spec) };
    return { connector: await this.email(spec) };
  }

  private async slack(spec: SlackInstanceSpec): Promise<Connector> {
    const token = await this.secrets.reveal(spec.botToken.ref, spec.botToken.ownerUserId, CONVERSATION_SECRET_KINDS.slackBotToken);
    const signingSecret = await this.secrets.reveal(spec.signingSecret.ref, spec.signingSecret.ownerUserId, CONVERSATION_SECRET_KINDS.slackSigningSecret);
    try {
      return new SlackConnector({ token, signingSecret, teamId: spec.instance, ...(spec.appId ? { appId: spec.appId } : {}), http: this.slackHttp, redactor: maskKnownSecrets });
    } catch {
      // The connector refuses a malformed token, secret, workspace or app id without naming the value.
      throw new InboundSetupError('BAD_CONFIG');
    }
  }

  /**
   * Lot C9.3, on the Gateway since 2026-12-26: the bot token read by reference (`discord.botToken`). No public key is given: the application has no « Interactions Endpoint
   * URL », and a call that would come over HTTP is refused. With `gateway` the connector polls; without it, it only sends. A malformed token or application id is `BAD_CONFIG`,
   * never named.
   */
  private async discord(spec: DiscordInstanceSpec, gateway?: DiscordGatewayOptions): Promise<DiscordConnector> {
    const token = await this.secrets.reveal(spec.botToken.ref, spec.botToken.ownerUserId, CONVERSATION_SECRET_KINDS.discordBotToken);
    try {
      return new DiscordConnector({ token, applicationId: spec.instance, http: this.discordHttp, redactor: maskKnownSecrets, ...(this.files ? { files: this.files } : {}), ...(gateway === undefined ? {} : { gateway }) });
    } catch {
      throw new InboundSetupError('BAD_CONFIG');
    }
  }

  /**
   * Lot C9.4: the account's access token read by reference (`matrix.accessToken`, exact owner and purpose) and handed to the connector privately. The
   * homeserver is the operator's URL: NO HTTP client is given (the connector speaks through the framework's guarded one: resolver and address ranges judged at
   * connection, plain `http` and private ranges only with `allowPrivate`). `allowedServers` is never left absent (absent would mean the whole federation): empty =
   * the bot's own server. The sentences posted to a refused room are the module's, in the instance's language. A malformed URL, token or account is
   * `BAD_CONFIG`, never named.
   */
  private async matrix(spec: MatrixInstanceSpec, since: string | null): Promise<MatrixConnector> {
    const accessToken = await this.secrets.reveal(spec.accessToken.ref, spec.accessToken.ownerUserId, CONVERSATION_SECRET_KINDS.matrixAccessToken);
    const notices = await matrixNoticesOf(this.locales, spec.lang);
    try {
      return new MatrixConnector({
        homeserver: spec.homeserver,
        accessToken,
        userId: `@${spec.instance}`,
        instance: spec.instance,
        since,
        guard: { allowPrivate: spec.allowPrivate === true },
        autoJoin: 'direct',
        allowedServers: matrixServersOf(spec),
        notices,
        redactor: maskKnownSecrets,
        tracer: connectorTracerOf(this.log),
      });
    } catch {
      throw new InboundSetupError('BAD_CONFIG');
    }
  }

  /**
   * Lot C9.5: the access token, the app secret and the verify token read by reference (`whatsapp.accessToken`, `whatsapp.appSecret`, `whatsapp.verifyToken`: exact
   * owner and purpose, fail closed) and handed to the connector privately. The HTTP client is the module's (`graph.facebook.com` only), the `window` the host's
   * (`WhatsAppWindows.portFor`: the connector refuses a free message to a person whose window it knows closed, before any call). A malformed id, secret, token
   * or version — or a verify token equal to the app secret — is `BAD_CONFIG`, never named.
   */
  private async whatsapp(spec: WhatsAppInstanceSpec): Promise<Connector> {
    const accessToken = await this.secrets.reveal(spec.accessToken.ref, spec.accessToken.ownerUserId, CONVERSATION_SECRET_KINDS.whatsappAccessToken);
    const appSecret = await this.secrets.reveal(spec.appSecret.ref, spec.appSecret.ownerUserId, CONVERSATION_SECRET_KINDS.whatsappAppSecret);
    const verifyToken = await this.secrets.reveal(spec.verifyToken.ref, spec.verifyToken.ownerUserId, CONVERSATION_SECRET_KINDS.whatsappVerifyToken);
    try {
      return new WhatsAppConnector({
        accessToken,
        appSecret,
        verifyToken,
        phoneNumberId: spec.instance,
        apiVersion: spec.apiVersion ?? WHATSAPP_API_VERSION,
        http: this.whatsappHttp,
        window: this.windows.portFor(spec.instance),
        redactor: maskKnownSecrets,
      });
    } catch {
      throw new InboundSetupError('BAD_CONFIG');
    }
  }

  /** The host's Signal configuration, read now (never kept past this build); an absent or throwing source reads as « not allowed, no socket » (fail closed). */
  private async signalHostConfig(): Promise<SignalHostConfig> {
    try {
      const read = this.signalHost ? await this.signalHost.read() : null;
      return read ?? { allowExperimental: false, endpoint: null };
    } catch {
      return { allowExperimental: false, endpoint: null };
    }
  }

  /**
   * Lot C9.6 (EXPERIMENTAL, unofficial): the Signal connector, only when BOTH keys are turned — the host's (`allowExperimental`, server configuration) and the
   * operator's (`acknowledgeUnofficialRisk` on the spec), each exactly `true` — judged BEFORE anything is read or opened (`EXPERIMENTAL_NOT_ALLOWED`,
   * `RISK_NOT_ACKNOWLEDGED`). The socket is the HOST's (`endpoint`, checked with the connector's own `parseSignalEndpoint`: a Unix socket, never TCP — no option turns TCP on —,
   * `NO_ENDPOINT` / `BAD_ENDPOINT`; nothing of the spec can name or change it); the account's number and ACI are read by reference (`signal.account`,
   * `signal.selfUuid`: exact owner and purpose, fail closed) and handed to the connector privately. A malformed number, ACI, label or trust option is `BAD_CONFIG`, never
   * named; the line to the daemon opened for the attempt is closed again when the connector is not built. The connector's `instance` is the spec's label.
   * The host's two daemon settings shape the connector: `receiveMode` (`manual`, the default: only the POLL line receives, every send line is `receives: false`; on a `multi`
   * daemon the poll line subscribes to the configured account ONLY, `subscribeAccount`) and `accountMode` (`multi`: `multiAccount` + `accountParam`; `single`: `expectedAccount` =
   * the configured number, no `account` parameter; both lines of an instance share one `SignalAccountGuard`), an unknown word being `BAD_RECEIVE_MODE` /
   * `BAD_ACCOUNT_MODE`. The persistent captcha-challenge flag (`SignalChallenges`) is read here: the connector starts blocked when one is pending, and persists a new one.
   */
  private async signalBuilt(spec: SignalInstanceSpec, host: SignalHostConfig, role: SignalLineRole, shared?: SignalAccountGuard): Promise<BuiltInstance> {
    if (host.allowExperimental !== true) throw new InboundSetupError('EXPERIMENTAL_NOT_ALLOWED');
    if (spec.acknowledgeUnofficialRisk !== true) throw new InboundSetupError('RISK_NOT_ACKNOWLEDGED');
    const endpoint = signalEndpointOf(host.endpoint);
    const trust = signalTrustOf(host);
    const accountMode = signalAccountModeSetting(host);
    const account = await this.secrets.reveal(spec.account.ref, spec.account.ownerUserId, CONVERSATION_SECRET_KINDS.signalAccount);
    const lines = signalLineOptionsOf(signalReceiveModeSetting(host), role, { mode: accountMode, number: account });
    const guard = shared ?? new SignalAccountGuard();
    const selfUuid = await this.secrets.reveal(spec.selfUuid.ref, spec.selfUuid.ownerUserId, CONVERSATION_SECRET_KINDS.signalSelfUuid);
    const challenge = await this.challenges?.hooksFor(spec.instance);
    let transport: ClosableSignalTransport | null = null;
    try {
      transport = new ClosableSignalTransport((this.signalTransports ?? DEFAULT_SIGNAL_TRANSPORTS).connect(endpoint, { ...trust, ...lines }));
      const connector = new SignalConnector({
        acceptUnofficialRisk: true,
        transport,
        account,
        selfUuid,
        instance: spec.instance,
        tracer: connectorTracerOf(this.log),
        ...(host.sendSpacingMs == null ? {} : { sendSpacingMs: host.sendSpacingMs }),
        ...(accountMode === 'single' ? { expectedAccount: account, accountParam: false } : { multiAccount: true, accountParam: true }),
        accountGuard: guard,
        ...(challenge === undefined ? {} : challenge),
      });
      const opened = transport;
      const untrack = this.challenges?.track(spec.instance, connector);
      return { connector, signal: { selfUuid: selfUuid.toLowerCase(), guard, close: () => (untrack?.(), opened.close()) } };
    } catch {
      transport?.close();
      throw new InboundSetupError('BAD_CONFIG');
    }
  }

  private async email(spec: EmailInstanceSpec): Promise<Connector> {
    const domain = this.options.emailMessageIdDomain;
    if (domain === null) throw new InboundSetupError('NO_MESSAGE_ID_DOMAIN');
    const secret = await this.secrets.reveal(spec.inboundKey.ref, spec.inboundKey.ownerUserId, CONVERSATION_SECRET_KINDS.emailInboundKey);
    try {
      return new EmailConnector({
        instance: spec.instance,
        sender: NO_SENDER,
        links: NO_LINKS,
        inbound: new HmacInboundAdapter({ secret, now: () => Date.now() }),
        messageIdDomain: domain,
        messageIdKey: this.keys.emailMessageIdKey(),
        fallbackSubject: 'notification',
        requireSenderAuth: this.options.requireSenderAuth,
        redactor: maskKnownSecrets,
        tracer: connectorTracerOf(this.log),
      });
    } catch {
      // A key under 32 bytes, a malformed instance or domain: refused at construction, never named.
      throw new InboundSetupError('BAD_CONFIG');
    }
  }
}
