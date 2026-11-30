/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable, Optional } from '@nestjs/common';
import { SecretRef } from '../core/connectors/core/cjs';
import type { VapidKeys } from '../core/connectors/webpush/cjs';
import { ConversationSecrets } from '../host/ConversationSecrets';
import {
  CONVERSATION_LOG,
  CONVERSATION_SECRET_KINDS,
  CONVERSATION_SECRET_STORE,
  ConversationSecretError,
  type ConversationLog,
  type ConversationSecretStore,
} from '../ports';
import type { WebhookSecretStore } from '../core/connectors/webhook/cjs';
import { currentNotifyDelivery } from './notifyContext';
import { NOTIFY_WEBHOOK_SECRET_KIND } from './notifyConstants';
import { CONVERSATION_NOTIFY_OPTIONS, type ResolvedNotifyOptions } from './notifyOptions';

/**
 * Reads the secrets of the notification lot BY REFERENCE, when a delivery is signed, and keeps nothing:
 * - the VAPID private key (`webpush.vapid`, owner exact: the operator's `null` unless the app named a user) through the module's `ConversationSecrets`, handed to the connector
 *   as a `SecretRef` (never a string a log could print);
 * - the signing key of a webhook (`webhook.signingKey`, owner = the person whose webhook it is) through the same store port with the SAME fail-closed rule. That kind is not yet
 *   in `CONVERSATION_SECRET_KINDS`, so `ConversationSecrets` would refuse it before asking the store; this reader applies the identical contract (a code, never the reference nor
 *   the cause; traced `conversation.notify.secret`) until the kind is added there.
 * Secrets are never written to a trace, a result or an error.
 */
@Injectable()
export class NotifySecretReader {
  constructor(
    private readonly secrets: ConversationSecrets,
    @Optional() @Inject(CONVERSATION_SECRET_STORE) private readonly store: ConversationSecretStore | null,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
    @Inject(CONVERSATION_NOTIFY_OPTIONS) private readonly options: ResolvedNotifyOptions,
  ) {}

  /** The VAPID pair as the connector wants it (`VapidSource`): the public key from the options, the private half read now. Throws a `ConversationSecretError` (a code only). */
  async vapid(): Promise<VapidKeys> {
    const config = this.options.webpush;
    if (config === null) throw new ConversationSecretError('NOT_FOUND');
    const value = await this.secrets.reveal(config.secretRef, config.secretOwnerUserId ?? null, CONVERSATION_SECRET_KINDS.webPushVapid);
    return { publicKey: config.publicKey, privateKey: new SecretRef(value) };
  }

  /** A webhook signing key by reference. Fails closed: any problem is a `ConversationSecretError` with a code only. */
  async webhookKey(ref: string, ownerUserId: number): Promise<string> {
    if (this.store === null) throw this.refuse('SECRET_STORE_MISSING');
    let value: unknown;
    try {
      value = await this.store.reveal(ref, ownerUserId, NOTIFY_WEBHOOK_SECRET_KIND);
    } catch {
      throw this.refuse('NOT_FOUND');
    }
    if (typeof value !== 'string' || value === '') throw this.refuse('SECRET_UNREADABLE');
    return value;
  }

  private refuse(code: 'SECRET_STORE_MISSING' | 'NOT_FOUND' | 'SECRET_UNREADABLE'): ConversationSecretError {
    this.log.trace('conversation.notify.secret', 'info', { code, scope: 'user', kind: NOTIFY_WEBHOOK_SECRET_KIND });
    return new ConversationSecretError(code);
  }
}

/**
 * The webhook connector's secret store: the signing key of THE delivery being made (the notifier's context names its reference and its owner), for exactly that target
 * address. The connector asks by address only, and two people may give the same URL, so the key is never looked up by address: a call outside a delivery, or for another
 * address than the delivery's, has no key (`NO_SECRET`, permanent: nothing is signed with a key that is not the person's); so does a reference the store does not know for
 * that person (`NOT_FOUND`). Any other store problem (missing store, unreadable value) is thrown: the connector reports it as `SECRET_STORE_FAILED`.
 */
export class ContextWebhookSecrets implements WebhookSecretStore {
  constructor(private readonly reader: NotifySecretReader) {}

  async secretsFor(address: string): Promise<readonly string[]> {
    const context = currentNotifyDelivery();
    if (context?.secret === undefined || context.secret.ownerUserId === null || context.delivery.target.address !== address) return [];
    try {
      return [await this.reader.webhookKey(context.secret.ref, context.secret.ownerUserId)];
    } catch (error) {
      // No key under that reference for that person: nothing to sign with, a permanent refusal (`NO_SECRET`), not a store failure that would be retried.
      if (error instanceof ConversationSecretError && error.code === 'NOT_FOUND') return [];
      throw error;
    }
  }
}
