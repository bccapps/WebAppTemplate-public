/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable, Optional, type OnApplicationShutdown } from '@nestjs/common';
import { maskKnownSecrets, type Connector, type HttpClient } from '../core/connectors/core/cjs';
import { EmailConnector, HmacInboundAdapter, type EmailSender, type LinkSigner } from '../core/connectors/email/cjs';
import { SlackConnector } from '../core/connectors/slack/cjs';
import { ConversationConnectors } from '../host/ConversationConnectors';
import { ConversationSecrets } from '../host/ConversationSecrets';
import { NotifyKeys } from '../notify/NotifyKeys';
import { CONVERSATION_LOG, CONVERSATION_SECRET_KINDS, ConversationSecretError, type ConversationLog } from '../ports';
import { connectorTracerOf } from '../telegram/connectorTracer';
import { isInstanceOf, traceChannel, type InboundChannel } from './inboundConstants';
import {
  CONVERSATION_INBOUND_OPTIONS,
  CONVERSATION_INBOUND_SOURCE,
  CONVERSATION_SLACK_HTTP,
  type EmailInstanceSpec,
  type InboundInstanceSource,
  type InboundInstanceSpec,
  type InboundRuntimeOptions,
  type SlackInstanceSpec,
} from './inboundOptions';

/** One webhook instance running in this process: its connector (holding its secrets privately) and its public facts. */
export interface InboundInstance {
  channel: InboundChannel;
  instance: string;
  connector: Connector;
  /** Public name (a workspace's), or null. */
  label: string | null;
  /** Public address to write to (an inbound mailbox), or null. */
  address: string | null;
}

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
const fingerprintOf = (spec: InboundInstanceSpec): string => JSON.stringify(spec);

const keyOf = (channel: string, instance: string): string => `${channel}:${instance}`;

/** Refusals another sync may lift (the store failed, not the spec). */
const TRANSIENT = new Set(['SECRET_UNREADABLE', 'SETUP_FAILED']);

class InboundSetupError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'InboundSetupError';
  }
}

/**
 * The webhook instances of the process (lots C9.1, C9.2): the app's list (`inbound.instances`, read at start-up, every 30 s on EVERY process — a webhook
 * may reach any API process — and on `sync()`), each spec built into its connector with its secrets read BY REFERENCE through the secrets port at that
 * moment (`slack.botToken`, `slack.signingSecret`, `email.inboundKey`: exact owner and purpose, fail closed) and handed to the connector privately — never
 * kept here, never traced. A Slack workspace also joins the module's connector registry (deliveries to a person: `ConversationChannelDeliveries`); an
 * inbound mailbox only receives (the notifier sends the mails people answer). A spec that fails (a secret refused, a malformed id) leaves no connector
 * behind: its webhooks get the uniform refusal and `status()` names the code. A changed spec (a rotated secret: a new reference) rebuilds the connector.
 */
@Injectable()
export class InboundInstances implements OnApplicationShutdown {
  private readonly running = new Map<string, { fingerprint: string; instance: InboundInstance }>();
  private readonly failed = new Map<string, { fingerprint: string; status: InboundInstanceStatus }>();
  private timer: NodeJS.Timeout | null = null;
  private syncing: Promise<void> | null = null;

  constructor(
    private readonly secrets: ConversationSecrets,
    private readonly connectors: ConversationConnectors,
    private readonly keys: NotifyKeys,
    @Inject(CONVERSATION_INBOUND_OPTIONS) private readonly options: InboundRuntimeOptions,
    @Inject(CONVERSATION_SLACK_HTTP) private readonly slackHttp: HttpClient,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
    @Optional() @Inject(CONVERSATION_INBOUND_SOURCE) private readonly source: InboundInstanceSource | null,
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

  /** Reads the app's list and applies it (new, changed, removed instances). One at a time; a list that fails changes nothing. */
  async sync(): Promise<void> {
    if (this.source === null) return;
    if (this.syncing !== null) return this.syncing;
    this.syncing = this.apply().finally(() => {
      this.syncing = null;
    });
    return this.syncing;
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
      if (spec && (spec.channel === 'slack' || spec.channel === 'email') && isInstanceOf(spec.channel, spec.instance)) wanted.set(keyOf(spec.channel, spec.instance), spec);
    }
    for (const key of [...this.running.keys(), ...this.failed.keys()]) {
      if (!wanted.has(key)) this.remove(key);
    }
    for (const [key, spec] of wanted) await this.ensure(key, spec);
  }

  private async ensure(key: string, spec: InboundInstanceSpec): Promise<void> {
    const fingerprint = fingerprintOf(spec);
    if (this.running.get(key)?.fingerprint === fingerprint) return;
    const failed = this.failed.get(key);
    // A refusal that cannot change without a new spec (another owner, a malformed id) is not tried again; an unreadable store is (next sync).
    if (failed?.fingerprint === fingerprint && !TRANSIENT.has(failed.status.code ?? '')) return;
    this.remove(key);
    try {
      const connector = spec.channel === 'slack' ? await this.slack(spec) : await this.email(spec);
      if (spec.channel === 'slack') this.connectors.register(connector);
      this.running.set(key, { fingerprint, instance: { channel: spec.channel, instance: spec.instance, connector, label: spec.label ?? null, address: spec.channel === 'email' ? (spec.address ?? null) : null } });
      traceChannel(this.log, spec.channel, 'inbound', 'info', { code: 'INSTANCE_READY', instance: spec.instance });
    } catch (error) {
      const code = error instanceof ConversationSecretError || error instanceof InboundSetupError ? error.code : 'SETUP_FAILED';
      this.failed.set(key, { fingerprint, status: { channel: spec.channel, instance: spec.instance, state: 'error', code } });
      traceChannel(this.log, spec.channel, 'refused', 'info', { code: `INSTANCE_${code}`, instance: spec.instance });
    }
  }

  private remove(key: string): void {
    const running = this.running.get(key);
    this.running.delete(key);
    this.failed.delete(key);
    if (running?.instance.channel === 'slack') this.connectors.unregister('slack', running.instance.instance);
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
