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
import { randomUUID } from 'node:crypto';
import type { Repository } from 'typeorm';
import type { DeliveryHost, DeliveryRecord, DeliveryTarget } from '../core/connectors/core/cjs';
import type { DeliverRequest } from '../core/kits/nest';
import { ConversationConfig } from '../ConversationConfig';
import { ConvCardHandleEntity } from '../entities/ConvCardHandleEntity';
import { ConvDeliveryEntity } from '../entities/ConvDeliveryEntity';
import { ConversationMessageRefs } from '../links/ConversationMessageRefs';
import { CONVERSATION_LOG, CONVERSATION_TARGET_RESOLVER, type ConversationLog, type ConversationTargetResolver, type ResolvedDelivery } from '../ports';
import { channelDeliveryFor } from './channelDeliveryContext';
import { ConversationKeyService } from './ConversationKeyService';
import { PressBindings } from './pressBindings';

/** Another worker holds the reservation of this delivery: the registry answers a transient failure, the core retries under the same key. */
export class DeliveryInFlightError extends Error {
  constructor() {
    super('DELIVERY_IN_FLIGHT');
    this.name = 'DeliveryInFlightError';
  }
}

/** What `resolve` leaves for `record` of the same call (the registry hands both the same `request` object). */
interface Pending {
  resolved: ResolvedDelivery;
  instance: string;
  /** The row this call reserved, or null (already delivered: an `edit`, or a `duplicate`). */
  reservation: { id: string; owner: string } | null;
  deliveredId: string | null;
}

/** Where one delivery's cards were sent, keyed (what `conv_card_handle` stores beside the card). */
interface HandleBinding {
  channel: string;
  instance: string;
  userId: number | null;
  accountRef: string;
  chatRef: string;
  messageRefs: string;
  expiresAt: number;
}

type TraceCode = 'IN_FLIGHT' | 'ALREADY_DELIVERED' | 'NO_TARGET' | 'NOT_SENT' | 'KEPT_UNCERTAIN' | 'DUPLICATE_SENT' | 'NO_PRESS_RULE' | 'REPLY_REFS_FAILED' | 'ROW_GONE';

/**
 * Transient codes after which the message MAY have left although the result says failed: the request was made and its answer is unknown
 * (deadline, broken connection, an oversized answer, a connector that threw, a 408 or a 5xx). Releasing the reservation then would let the core's
 * retry send a second message at once; the reservation is kept until its lease runs out (`conversation_deliveryLeaseSeconds`), after which the retry
 * takes it over. Every other failure (permanent, unauthorized, rate limited, a refusal before any request) releases it.
 */
const UNCERTAIN_CODES: ReadonlySet<string> = new Set(['TIMEOUT', 'NETWORK', 'BODY_TOO_LARGE', 'CONNECTOR_THREW', 'DELIVER_FAILED', 'HTTP_408']);

export function isUncertainResult(result: DeliveryRecord['result']): boolean {
  if (result.status !== 'failed' || result.failure !== 'transient') return false;
  const code = result.code ?? '';
  return UNCERTAIN_CODES.has(code) || /^HTTP_5\d\d$/.test(code);
}

/** The channel's own ids a delivery row keeps (`sent_refs`); none when it is unreadable. */
export const parseRefs = (text: string): string[] => {
  try {
    const value: unknown = JSON.parse(text);
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
};

/**
 * The host's side of the connector framework's `deliver`. `resolve` finds the target (the app's `ConversationTargetResolver`) and RESERVES
 * `(channel, instance, recipient, key)` atomically before anything is sent: an INSERT that loses to the unique index, then one conditional
 * UPDATE that takes over a reservation whose lease ran out; the winner is the row whose `owner` is the call's own token. `record` settles
 * it: the sent refs are written, and the row becomes `delivered`, ONLY after a `sent` result (a failure releases the reservation, or a retry of
 * the core would be taken for a duplicate and never sent — except an UNCERTAIN failure, `isUncertainResult`: the message may have left, so the
 * reservation stays until its lease runs out); every write is conditional on the owner, so a worker that lost its reservation
 * settles nothing. Card handles (`handle → card`, keyed bindings) are stored after `sent` only.
 */
@Injectable()
export class ConversationDeliveryHost implements DeliveryHost {
  private readonly pending = new WeakMap<DeliverRequest, Pending>();

  constructor(
    @InjectRepository(ConvDeliveryEntity) private readonly deliveries: Repository<ConvDeliveryEntity>,
    @InjectRepository(ConvCardHandleEntity) private readonly handles: Repository<ConvCardHandleEntity>,
    private readonly keys: ConversationKeyService,
    private readonly bindings: PressBindings,
    private readonly config: ConversationConfig,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
    @Optional() @Inject(CONVERSATION_TARGET_RESOLVER) private readonly targets: ConversationTargetResolver | null,
    @Optional() private readonly messageRefs: ConversationMessageRefs | null = null,
  ) {}

  async resolve(request: DeliverRequest): Promise<DeliveryTarget | undefined> {
    // A delivery the module itself is making on a webhook channel (lots C9.x, `ConversationChannelDeliveries`) first: exactly that request, this call chain.
    const resolved = channelDeliveryFor(request) ?? (await this.targets?.resolve(request));
    if (resolved === undefined) {
      this.trace(request, 'info', 'NO_TARGET');
      return undefined;
    }
    const instance = resolved.instance ?? '';
    const existing = await this.rowOf(request, instance);
    if (existing?.state === 'delivered') {
      this.pending.set(request, { resolved, instance, reservation: null, deliveredId: existing.id });
      if (!request.edit) this.trace(request, 'info', 'ALREADY_DELIVERED');
      return targetOf(resolved, parseRefs(existing.sentRefs));
    }
    const owner = randomUUID();
    const held = await this.reserve(request, resolved, instance, owner);
    if (held === null) {
      this.trace(request, 'info', 'IN_FLIGHT');
      throw new DeliveryInFlightError();
    }
    this.pending.set(request, { resolved, instance, reservation: { id: held, owner }, deliveredId: null });
    return targetOf(resolved, undefined);
  }

  async record(request: DeliverRequest, record: DeliveryRecord): Promise<void> {
    const call = this.pending.get(request);
    if (call === undefined) return;
    this.pending.delete(request);
    const sent = record.result.status === 'sent';
    // The row gone meanwhile: the account was unlinked (or erased) while the message was on its way. Its buttons and replies must not come back to life.
    let kept = true;
    if (call.reservation !== null) kept = await this.settleReservation(request, call.reservation, record, sent);
    else if (sent && request.edit && call.deliveredId !== null) kept = await this.updateRefs(call.deliveredId, this.storedRefs(request.channel, record.sent));
    if (!kept) return;
    if (sent) await this.storeHandles(request, call, record);
    if (sent) await this.storeReplyRefs(request, call, record);
  }

  private async rowOf(request: DeliverRequest, instance: string): Promise<ConvDeliveryEntity | null> {
    return this.deliveries.findOne({ where: { channel: request.channel, instance, recipient: request.recipient, deliveryKey: request.key } });
  }

  /** The id of the row this call now holds, or null when another worker holds it. */
  private async reserve(request: DeliverRequest, resolved: ResolvedDelivery, instance: string, owner: string): Promise<string | null> {
    const now = Date.now();
    const until = now + this.config.deliveryLeaseMs();
    const id = randomUUID();
    await this.deliveries
      .createQueryBuilder()
      .insert()
      .values({ id, channel: request.channel, instance, recipient: request.recipient, deliveryKey: request.key, state: 'reserved', owner, reservedUntil: until, userId: resolved.userId, sentRefs: '[]', createdAt: now, updatedAt: now })
      .orIgnore()
      .execute();
    await this.deliveries
      .createQueryBuilder()
      .update()
      .set({ owner, reservedUntil: until, userId: resolved.userId, updatedAt: now })
      .where('channel = :channel AND instance = :instance AND recipient = :recipient AND delivery_key = :key', { channel: request.channel, instance, recipient: request.recipient, key: request.key })
      .andWhere('state = :reserved AND reserved_until <= :now', { reserved: 'reserved', now })
      .execute();
    const row = await this.rowOf(request, instance);
    return row !== null && row.state === 'reserved' && row.owner === owner ? row.id : null;
  }

  /** False when the delivery's row is gone (nothing more may be stored for it). */
  private async settleReservation(request: DeliverRequest, held: { id: string; owner: string }, record: DeliveryRecord, sent: boolean): Promise<boolean> {
    if (!sent && isUncertainResult(record.result)) {
      this.trace(request, 'info', 'KEPT_UNCERTAIN', record.result.status);
      return true;
    }
    if (!sent) {
      await this.deliveries.delete({ id: held.id, owner: held.owner, state: 'reserved' });
      this.trace(request, 'info', 'NOT_SENT', record.result.status);
      return true;
    }
    const done = await this.deliveries.update({ id: held.id, owner: held.owner, state: 'reserved' }, { state: 'delivered', sentRefs: JSON.stringify(this.storedRefs(request.channel, record.sent)), updatedAt: Date.now() });
    if (done.affected !== 1 && !(await this.deliveries.existsBy({ id: held.id }))) {
      this.trace(request, 'info', 'ROW_GONE', 'sent');
      return false;
    }
    if (done.affected === 1) this.trace(request, 'ok', undefined, 'sent');
    // The reservation was taken over (the lease ran out during a slow send): the message went out, and so may have a second one.
    else this.trace(request, 'violation', 'DUPLICATE_SENT', 'sent');
    return true;
  }

  /** The ids a delivery row keeps: the connector's own, or none when the channel's rule says they are personal data (`PressBindingRule.keepsSentIds`). */
  private storedRefs(channel: string, sent: readonly string[]): readonly string[] {
    return this.bindings.ruleOf(channel)?.keepsSentIds === false ? [] : sent;
  }

  private async updateRefs(id: string, refs: readonly string[]): Promise<boolean> {
    return (await this.deliveries.update({ id, state: 'delivered' }, { sentRefs: JSON.stringify(refs), updatedAt: Date.now() })).affected === 1;
  }

  private async storeHandles(request: DeliverRequest, call: Pending, record: DeliveryRecord): Promise<void> {
    if (record.handles.length === 0) return;
    const rule = this.bindings.ruleOf(request.channel);
    if (rule === undefined) {
      this.trace(request, 'info', 'NO_PRESS_RULE');
      return;
    }
    const hasher = this.keys.refHasher();
    const { channel } = request;
    // The instance the registry really used (`DeliveryRecord.instance`): when the resolver named none, the channel's default one served, and a press
    // comes back through THAT connector. Falls back on the one the resolver named.
    const instance = record.instance ?? call.instance;
    const chat = call.resolved.target.address;
    const place = rule.sentPlace?.(call.resolved.account, chat, record.sent) ?? { account: call.resolved.account, chat };
    const base: HandleBinding = {
      channel,
      instance,
      userId: call.resolved.userId,
      accountRef: hasher.ref(channel, rule.accountRawId?.(place.account) ?? place.account),
      chatRef: hasher.ref(channel, place.chat),
      messageRefs: JSON.stringify(record.sent.map((sent) => hasher.ref(channel, rule.sentRawId(instance, chat, sent)))),
      expiresAt: call.resolved.buttonsExpireAt,
    };
    for (const { handle, card } of record.handles) await this.upsertHandle(handle, card, base);
  }

  /**
   * `ResolvedDelivery.replyRefs`: each sent message becomes a keyed reference of the conversation (an inbound reply to it finds the conversation). Only
   * for an account (`userId`) and a channel with a press rule (its `sentRawId` names a message the way an inbound `replyToRef` does). A failure is traced,
   * never thrown: the message went out, only the reply routing is lost.
   */
  private async storeReplyRefs(request: DeliverRequest, call: Pending, record: DeliveryRecord): Promise<void> {
    const { replyRefs, userId, conversationId, target } = call.resolved;
    const rule = this.bindings.ruleOf(request.channel);
    if (replyRefs === undefined || userId === null || this.messageRefs === null || rule === undefined || record.sent.length === 0) return;
    const instance = record.instance ?? call.instance;
    try {
      const at = Date.now();
      for (const sent of record.sent) {
        await this.messageRefs.record({ channel: request.channel, instance, rawMessageId: rule.sentRawId(instance, target.address, sent), conversationId, ...(replyRefs.subject === undefined ? {} : { subject: replyRefs.subject }), userId, at });
      }
    } catch {
      this.trace(request, 'info', 'REPLY_REFS_FAILED');
    }
  }

  private async upsertHandle(handle: string, card: DeliveryRecord['handles'][number]['card'], base: HandleBinding): Promise<void> {
    const key = { handle, channel: base.channel, instance: base.instance, accountRef: base.accountRef, chatRef: base.chatRef };
    const updated = await this.handles.update(key, { messageRefs: base.messageRefs, expiresAt: base.expiresAt });
    if (updated.affected === 1) return;
    await this.handles
      .createQueryBuilder()
      .insert()
      .values({ id: randomUUID(), ...base, handle, conversationId: card.conversationId, kind: card.kind, cardRef: card.cardRef, partIndex: card.kind === 'part' ? card.partIndex : null, createdAt: Date.now() })
      .orIgnore()
      .execute();
  }

  private trace(request: DeliverRequest, outcome: 'ok' | 'violation' | 'info', code?: TraceCode, status?: string): void {
    this.log.trace('conversation.delivery', outcome, {
      channel: request.channel,
      deliveryKey: request.key,
      edit: request.edit,
      ...(code === undefined ? {} : { code }),
      ...(status === undefined ? {} : { status }),
    });
  }
}

function targetOf(resolved: ResolvedDelivery, delivered: readonly string[] | undefined): DeliveryTarget {
  return {
    // Named by the resolver (the bot the conversation lives on), else absent: the registry then uses the channel's default instance.
    ...(resolved.instance ? { instance: resolved.instance } : {}),
    target: resolved.target,
    conversationId: resolved.conversationId,
    cards: resolved.cards,
    buttonsExpireAt: resolved.buttonsExpireAt,
    ...(delivered === undefined ? {} : { delivered }),
  };
}
