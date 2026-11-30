/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable } from '@nestjs/common';
import { ConnectorRegistry, ConnectorTracer, maskKnownSecrets, type Connector } from '../core/connectors/core/cjs';
import type { WebhookRefusal, WebhookVerdict } from '../core/connectors/core/cjs';
import { EmailConnector, type InboundMailAdapter, type LinkSigner } from '../core/connectors/email/cjs';
import { WebPushConnector } from '../core/connectors/webpush/cjs';
import { WebhookConnector } from '../core/connectors/webhook/cjs';
import { traceOfConnectorRecord } from '../host/conversationTrace';
import { ConversationDeliveryHost } from '../host/ConversationDeliveryHost';
import { CONVERSATION_LOG, type ConversationLog } from '../ports';
import { NOTIFY_CHANNELS, NOTIFY_EMAIL_INSTANCE, NOTIFY_WEBPUSH_INSTANCE, WEBHOOK_INSTANCES, type NotifyChannel } from './notifyConstants';
import { CONVERSATION_NOTIFY_EMAIL_SENDER, CONVERSATION_NOTIFY_OPTIONS, type ConversationNotifyEmailSender, type ResolvedNotifyOptions } from './notifyOptions';
import { NOTIFY_DELIVERY_HOST } from './notifyTokens';
import { NotifyKeys } from './NotifyKeys';
import { ContextWebhookSecrets, NotifySecretReader } from './NotifySecretReader';

/** The e-mail connector receives nothing here (the notifier only sends): every inbound call is refused. */
const NO_INBOUND: InboundMailAdapter = {
  verify: (): WebhookVerdict => ({ ok: false, code: 'NOT_SUPPORTED' satisfies WebhookRefusal }),
  normalize: () => [],
};

/** A notice has no button, so no link is ever signed: a request for one is refused (the delivery fails rather than send a dead link). */
const NO_LINKS: LinkSigner = {
  linkFor: () => null,
  verify: () => ({ ok: false, code: 'LINK_BAD_BASE' }),
};

/**
 * The connector registry of the notification lot: the framework's `ConnectorRegistry` on a `ConversationDeliveryHost` of its own (the SAME reservation table,
 * `conv_delivery`, and rules as every delivery of the module, but its target comes from the notifier through `NotifyTargetResolver`, never from the app's
 * resolver) and the connectors the options turn on:
 * - `webpush`: VAPID pair read by reference at each delivery, topic and tag HMAC keyed by `NotifyKeys`;
 * - `email`: the e-mail port (default `common`'s `EmailService`), Message-IDs keyed by `NotifyKeys`;
 * - `webhook`: ONE INSTANCE PER TRUST LEVEL (`user`: https and public targets only; `admin`: `allowPrivate`, a target an administrator chose), signing key per
 *   delivery through the context (`ContextWebhookSecrets`).
 * A setup error in an option (a malformed VAPID key or domain) throws when the module starts. Without options a channel has no connector (`enabledKinds` leaves it out).
 */
@Injectable()
export class NotifyConnectors {
  readonly registry: ConnectorRegistry;
  readonly kinds: readonly NotifyChannel[];

  constructor(
    @Inject(NOTIFY_DELIVERY_HOST) host: ConversationDeliveryHost,
    @Inject(CONVERSATION_NOTIFY_OPTIONS) options: ResolvedNotifyOptions,
    @Inject(CONVERSATION_LOG) log: ConversationLog,
    @Inject(CONVERSATION_NOTIFY_EMAIL_SENDER) sender: ConversationNotifyEmailSender | null,
    keys: NotifyKeys,
    secrets: NotifySecretReader,
  ) {
    const tracer = new ConnectorTracer({
      write: (record) => {
        const { check, outcome, fields } = traceOfConnectorRecord(record);
        log.trace(check, outcome, fields);
      },
    });
    this.registry = new ConnectorRegistry({ host, redactor: maskKnownSecrets, tracer });
    const kinds: NotifyChannel[] = [];
    const add = (kind: NotifyChannel, connector: Connector, registerOptions?: { default?: boolean }): void => {
      this.registry.register(connector, registerOptions);
      if (!kinds.includes(kind)) kinds.push(kind);
    };
    if (options.webpush !== null) add('webpush', this.webPush(options, keys, secrets, tracer));
    if (options.email !== null && sender !== null) add('email', this.email(options, keys, sender, tracer));
    if (options.webhook) {
      const webhook = (instance: string, allowPrivate: boolean): WebhookConnector => new WebhookConnector({ secrets: new ContextWebhookSecrets(secrets), instance, guard: { allowPrivate }, tracer });
      add('webhook', webhook(WEBHOOK_INSTANCES.user, false), { default: true });
      add('webhook', webhook(WEBHOOK_INSTANCES.admin, true));
    }
    this.kinds = NOTIFY_CHANNELS.filter((kind) => kinds.includes(kind));
  }

  private webPush(options: ResolvedNotifyOptions, keys: NotifyKeys, secrets: NotifySecretReader, tracer: ConnectorTracer): WebPushConnector {
    const config = options.webpush as NonNullable<ResolvedNotifyOptions['webpush']>;
    return new WebPushConnector({
      vapid: () => secrets.vapid(),
      instance: NOTIFY_WEBPUSH_INSTANCE,
      contact: config.contact,
      topicKey: keys.webPushTopicKey(),
      defaultTitle: options.appName,
      ...(options.baseUrl === undefined ? {} : { appOrigin: options.baseUrl }),
      ...(config.allowLocalDevOrigin === true ? { allowLocalDevOrigin: true } : {}),
      ...(config.pushHosts === undefined ? {} : { pushHosts: config.pushHosts }),
      ...(config.ttlSeconds === undefined ? {} : { ttlSeconds: config.ttlSeconds }),
      redactor: maskKnownSecrets,
      tracer,
    });
  }

  private email(options: ResolvedNotifyOptions, keys: NotifyKeys, sender: ConversationNotifyEmailSender, tracer: ConnectorTracer): EmailConnector {
    const config = options.email as NonNullable<ResolvedNotifyOptions['email']>;
    return new EmailConnector({
      instance: config.instance ?? NOTIFY_EMAIL_INSTANCE,
      sender,
      links: NO_LINKS,
      inbound: NO_INBOUND,
      messageIdDomain: config.messageIdDomain,
      messageIdKey: keys.emailMessageIdKey(),
      fallbackSubject: config.fallbackSubject,
      ...(config.subjectPrefix === undefined ? {} : { subjectPrefix: config.subjectPrefix }),
      redactor: maskKnownSecrets,
      tracer,
    });
  }
}
