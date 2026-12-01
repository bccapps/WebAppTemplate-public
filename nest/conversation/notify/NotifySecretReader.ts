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
import type { WebhookSecretStore } from '../core/connectors/webhook/cjs';
import { ConversationSecrets } from '../host/ConversationSecrets';
import { CONVERSATION_SECRET_KINDS, ConversationSecretError } from '../ports';
import { currentNotifyDelivery } from './notifyContext';
import { CONVERSATION_NOTIFY_OPTIONS, CONVERSATION_VAPID_KEYS, StaticVapidKeys, type ConversationVapidKeySource, type ResolvedNotifyOptions } from './notifyOptions';

/**
 * Reads the secrets of the notification lot BY REFERENCE, when a delivery is signed, and keeps nothing. Both go through the module's `ConversationSecrets` (one fail-closed
 * rule, one trace: `conversation.secret.refused`, never the reference nor the cause):
 * - the VAPID private key (`webpush.vapid`, owner exact: the operator's `null` unless the app named a user), handed to the connector as a `SecretRef` (never a string a log
 *   could print);
 * - the signing key of a webhook (`webhook.signingKey`, owner = the person whose webhook it is, never `null`).
 * A reference or an owner the store does not know is a `ConversationSecretError('NOT_FOUND')` (the adapter's contract); a raw store failure is `SECRET_UNREADABLE`.
 * Secrets are never written to a trace, a result or an error.
 */
@Injectable()
export class NotifySecretReader {
  private readonly keys: ConversationVapidKeySource;

  constructor(
    private readonly secrets: ConversationSecrets,
    @Inject(CONVERSATION_NOTIFY_OPTIONS) options: ResolvedNotifyOptions,
    @Optional() @Inject(CONVERSATION_VAPID_KEYS) keys?: ConversationVapidKeySource | null,
  ) {
    this.keys = keys ?? new StaticVapidKeys(options.webpush);
  }

  /**
   * The VAPID pair as the connector wants it (`VapidSource`): the public key and the reference from the key source (the SAME source `GET /me/webpush` hands to the
   * browsers), the private half read now. Throws a `ConversationSecretError` (a code only): `NOT_FOUND` when the app has no pair.
   */
  async vapid(): Promise<VapidKeys> {
    const pair = await this.keys.current();
    if (pair === null) throw new ConversationSecretError('NOT_FOUND');
    const value = await this.secrets.reveal(pair.secretRef, pair.secretOwnerUserId ?? null, CONVERSATION_SECRET_KINDS.webPushVapid);
    return { publicKey: pair.publicKey, privateKey: new SecretRef(value), ...(pair.contact === undefined ? {} : { contact: pair.contact }) };
  }

  /** A webhook signing key by reference, for exactly its owner. Fails closed: any problem is a `ConversationSecretError` with a code only. */
  webhookKey(ref: string, ownerUserId: number): Promise<string> {
    return this.secrets.reveal(ref, ownerUserId, CONVERSATION_SECRET_KINDS.webhookSigningKey);
  }
}

/**
 * The webhook connector's secret store: the signing key of THE delivery being made (the notifier's context names its reference and its owner), for exactly that target
 * address. The connector asks by address only, and two people may give the same URL, so the key is never looked up by address: a call outside a delivery, or for another
 * address than the delivery's, has no key (`NO_SECRET`, permanent: nothing is signed with a key that is not the person's); so does a reference the store does not know for
 * that person (the adapter answers `ConversationSecretError('NOT_FOUND')`). Any other problem (no store, `SECRET_UNREADABLE`: an empty value or a raw store failure, which may pass) is thrown, like
 * `ConversationSecrets` maps it: the connector reports it as `SECRET_STORE_FAILED` (transient), never as a missing key.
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
