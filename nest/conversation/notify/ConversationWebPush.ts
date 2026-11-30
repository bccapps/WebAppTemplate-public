/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import type { Repository } from 'typeorm';
import { isUniqueViolation } from '../../common/utils/dbErrors';
import { allowedPushEndpoint, parseWebPushAddress, pushHostPatterns, webPushAddress } from '../core/connectors/webpush/cjs';
import { ConversationUserChannels } from '../host/ConversationUserChannels';
import { CONVERSATION_LOG, type ConversationLog } from '../ports';
import { ConvWebPushSubscriptionEntity } from '../entities/ConvWebPushSubscriptionEntity';
import { ConversationNotifyError } from './notifyErrors';
import { CONVERSATION_NOTIFY_OPTIONS, CONVERSATION_VAPID_KEYS, StaticVapidKeys, type ConversationVapidKeySource, type ResolvedNotifyOptions } from './notifyOptions';

/** What a browser gives (`PushSubscription.toJSON()`): the endpoint and the two public keys. */
export interface WebPushSubscribeInput {
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent?: string | null;
}

/** A row of the app's previous store (`importRows`). */
export interface WebPushImport extends WebPushSubscribeInput {
  userId: number;
  createdAt?: number;
  lastUsedAt?: number | null;
}

/** Counts of an import: `source = copied + present + skipped` (`consistent`). */
export interface WebPushImportCounts {
  source: number;
  copied: number;
  present: number;
  skipped: number;
  consistent: boolean;
}

export interface WebPushSubscriptionView {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  /** The address the connector sends to (`webPushAddress`). Personal data: never traced. */
  address: string;
}

const validUser = (userId: unknown): userId is number => typeof userId === 'number' && Number.isSafeInteger(userId) && userId > 0;
const USER_AGENT_MAX = 256;
/** The longest endpoint the connector accepts (its `MAX_ENDPOINT_CHARS`, not part of its public surface). */
const MAX_ENDPOINT_CHARS = 2048;
/** Two key strings are the same (constant time: the `auth` secret is what proves the poster holds the browser's subscription). */
function sameKey(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
const shapeOf = (input: { endpoint: unknown; p256dh: unknown; auth: unknown }): boolean =>
  typeof input.endpoint === 'string' && input.endpoint.length > 0 && input.endpoint.length <= MAX_ENDPOINT_CHARS && typeof input.p256dh === 'string' && typeof input.auth === 'string' &&
  parseWebPushAddress(webPushAddress({ endpoint: input.endpoint, p256dh: input.p256dh, auth: input.auth })) !== null;

/**
 * The Web Push subscriptions of the people (`conv_webpush_subscription`, one row per browser, `endpoint` unique) and the public half of the VAPID pair.
 * A subscription is refused unless its endpoint is on the push-service allow-list of the connector (https, a known push host: a person cannot make the
 * server call any address) and its keys decode (65-byte point, 16-byte secret). The private VAPID key is never here. A browser that subscribes again under
 * another account MOVES its row to that account (one browser, one person at a time) ONLY when it posts the very keys stored for that endpoint (the `auth` secret is the proof
 * that it holds the subscription: an endpoint alone is not); otherwise the request is refused as an invalid endpoint, the same answer as for a malformed one, and traced
 * `move-refused`. Every query is scoped to the caller's `userId`.
 */
@Injectable()
export class ConversationWebPush {
  private readonly patterns: string[];
  private readonly keys: ConversationVapidKeySource;

  constructor(
    @InjectRepository(ConvWebPushSubscriptionEntity) private readonly rows: Repository<ConvWebPushSubscriptionEntity>,
    private readonly channels: ConversationUserChannels,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
    @Inject(CONVERSATION_NOTIFY_OPTIONS) private readonly options: ResolvedNotifyOptions,
    @Optional() @Inject(CONVERSATION_VAPID_KEYS) keys?: ConversationVapidKeySource | null,
  ) {
    this.patterns = pushHostPatterns(options.webpush?.pushHosts);
    this.keys = keys ?? new StaticVapidKeys(options.webpush);
  }

  /** The channel is configured (Web Push options given). Whether a pair exists now: `publicKey()`. */
  available(): boolean {
    return this.options.webpush !== null;
  }

  /**
   * The VAPID public key handed to `pushManager.subscribe` (the key source's, the one every push is signed with), or null when the channel is not configured or the app
   * has no pair. A source that fails answers null (the channel is unavailable; never an error page).
   */
  async publicKey(): Promise<string | null> {
    if (!this.available()) return null;
    try {
      return (await this.keys.current())?.publicKey ?? null;
    } catch {
      this.log.trace('conversation.notify.webpush', 'info', { action: 'refused', code: 'CHANNEL_UNAVAILABLE' });
      return null;
    }
  }

  async count(userId: number): Promise<number> {
    return validUser(userId) ? this.rows.count({ where: { userId } }) : 0;
  }

  /** The person's subscriptions, oldest first (the notifier sends to each). */
  async listFor(userId: number): Promise<WebPushSubscriptionView[]> {
    if (!validUser(userId)) return [];
    const found = await this.rows.find({ where: { userId }, order: { createdAt: 'ASC', id: 'ASC' } });
    return found.map((row) => ({ id: row.id, endpoint: row.endpoint, p256dh: row.p256dh, auth: row.auth, address: webPushAddress({ endpoint: row.endpoint, p256dh: row.p256dh, auth: row.auth }) }));
  }

  /** Stores (or refreshes) the browser's subscription for the person and turns their `webpush` channel on when they never chose. */
  async subscribe(userId: number, input: unknown, now = Date.now()): Promise<{ subscriptions: number }> {
    if (!validUser(userId)) throw new ConversationNotifyError('INVALID_INPUT');
    if ((await this.publicKey()) === null) throw this.refuse('CHANNEL_UNAVAILABLE');
    const sub = this.checked(input);
    const existing = await this.rows.findOne({ where: { endpoint: sub.endpoint } });
    if ((existing === null || existing.userId !== userId) && (await this.rows.count({ where: { userId } })) >= this.options.maxSubscriptionsPerUser) throw this.refuse('LIMIT_REACHED');
    const action = await this.store(userId, sub, existing, now);
    if (action === 'move-refused') {
      this.log.trace('conversation.notify.webpush', 'info', { action });
      throw new ConversationNotifyError('INVALID_INPUT', 'endpoint');
    }
    if ((await this.channels.get(userId, 'webpush')) === null) await this.channels.setEnabled(userId, 'webpush', true, now);
    this.log.trace('conversation.notify.webpush', 'ok', { action });
    return { subscriptions: await this.count(userId) };
  }

  /** Removes the person's own subscription for `endpoint`; a stranger's or an unknown endpoint is untouched and answers the same. */
  async unsubscribe(userId: number, endpoint: unknown): Promise<{ subscriptions: number }> {
    if (!validUser(userId) || typeof endpoint !== 'string' || endpoint.length === 0 || endpoint.length > MAX_ENDPOINT_CHARS) throw new ConversationNotifyError('INVALID_INPUT', 'endpoint');
    const { affected } = await this.rows.delete({ userId, endpoint });
    this.log.trace('conversation.notify.webpush', 'ok', { action: 'unsubscribed', removed: affected ?? 0 });
    return { subscriptions: await this.count(userId) };
  }

  /** Removes one subscription the push service reported gone (`SUBSCRIPTION_GONE`) or that keeps being refused. By row id, never by endpoint of a request. */
  async remove(id: string, reason: 'gone' | 'refused'): Promise<boolean> {
    const { affected } = await this.rows.delete({ id });
    if ((affected ?? 0) > 0) this.log.trace('conversation.notify.webpush', 'ok', { action: reason });
    return (affected ?? 0) > 0;
  }

  async touch(id: string, now = Date.now()): Promise<void> {
    await this.rows.update({ id }, { lastUsedAt: now });
  }

  /**
   * Copies the subscriptions of the app's previous store: insert or ignore on `endpoint` (a row already here is never overwritten, whoever owns it), the
   * shape of the endpoint and keys checked (the allow-list is the connector's, at delivery). Never touches the source. Returns the counts.
   */
  async importRows(rows: readonly WebPushImport[], now = Date.now()): Promise<WebPushImportCounts> {
    const counts = { source: rows.length, copied: 0, present: 0, skipped: 0 };
    for (const row of rows) {
      if (!validUser(row.userId) || !shapeOf(row)) {
        counts.skipped += 1;
        continue;
      }
      if (await this.insertImported(row, now)) counts.copied += 1;
      else counts.present += 1;
    }
    const consistent = counts.source === counts.copied + counts.present + counts.skipped;
    this.log.trace('conversation.notify.migration', consistent ? 'ok' : 'violation', { what: 'webpush', ...counts });
    return { ...counts, consistent };
  }

  /** The account's subscriptions (erasure). */
  async forgetUser(userId: number): Promise<number> {
    if (!validUser(userId)) return 0;
    return (await this.rows.delete({ userId })).affected ?? 0;
  }

  private checked(input: unknown): WebPushSubscribeInput {
    const body = typeof input === 'object' && input !== null && !Array.isArray(input) ? (input as Record<string, unknown>) : null;
    if (body === null) throw this.refuse('INVALID_INPUT', 'endpoint');
    const keys = typeof body.keys === 'object' && body.keys !== null ? (body.keys as Record<string, unknown>) : body;
    const { endpoint } = body;
    const { p256dh, auth } = keys;
    if (typeof endpoint !== 'string' || allowedPushEndpoint(endpoint, this.patterns, false) === null) throw this.refuse('INVALID_INPUT', 'endpoint');
    if (!shapeOf({ endpoint, p256dh, auth })) throw this.refuse('INVALID_INPUT', 'keys');
    const agent = typeof body.userAgent === 'string' ? body.userAgent.slice(0, USER_AGENT_MAX) : null;
    return { endpoint, p256dh: p256dh as string, auth: auth as string, userAgent: agent };
  }

  private refuse(code: 'INVALID_INPUT' | 'CHANNEL_UNAVAILABLE' | 'LIMIT_REACHED', field?: string): ConversationNotifyError {
    this.log.trace('conversation.notify.webpush', 'info', { action: 'refused', code });
    return new ConversationNotifyError(code, field);
  }

  /**
   * Insert, refresh the person's own row, or take the endpoint over from another person (only with that row's own keys). One statement decides each case (a conflict never
   * leaves two rows): the take-over matches the stored keys in its WHERE, so a row changed meanwhile is not taken.
   */
  private async store(userId: number, sub: WebPushSubscribeInput, existing: ConvWebPushSubscriptionEntity | null, now: number): Promise<'subscribed' | 'moved' | 'refreshed' | 'move-refused'> {
    let current = existing;
    if (current === null) {
      try {
        await this.rows.insert({ id: randomUUID(), userId, endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth, userAgent: sub.userAgent ?? null, createdAt: now, lastUsedAt: null });
        return 'subscribed';
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        // Someone inserted it meanwhile: the same rules apply to the row that is there now.
        current = await this.rows.findOne({ where: { endpoint: sub.endpoint } });
        if (current === null) throw error;
      }
    }
    const changes = { userId, p256dh: sub.p256dh, auth: sub.auth, userAgent: sub.userAgent ?? null };
    if (current.userId === userId) {
      await this.rows.update({ endpoint: sub.endpoint, userId }, changes);
      return 'refreshed';
    }
    if (!sameKey(current.p256dh, sub.p256dh) || !sameKey(current.auth, sub.auth)) return 'move-refused';
    const { affected } = await this.rows.update({ endpoint: sub.endpoint, userId: current.userId, p256dh: current.p256dh, auth: current.auth }, changes);
    return (affected ?? 0) > 0 ? 'moved' : 'move-refused';
  }

  private async insertImported(row: WebPushImport, now: number): Promise<boolean> {
    if ((await this.rows.count({ where: { endpoint: row.endpoint } })) > 0) return false;
    const agent = typeof row.userAgent === 'string' ? row.userAgent.slice(0, USER_AGENT_MAX) : null;
    try {
      await this.rows.insert({ id: randomUUID(), userId: row.userId, endpoint: row.endpoint, p256dh: row.p256dh, auth: row.auth, userAgent: agent, createdAt: Number.isSafeInteger(row.createdAt) ? (row.createdAt as number) : now, lastUsedAt: Number.isSafeInteger(row.lastUsedAt) ? (row.lastUsedAt as number) : null });
      return true;
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      return false;
    }
  }
}
