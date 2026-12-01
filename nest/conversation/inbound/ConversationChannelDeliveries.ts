/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable, Optional } from '@nestjs/common';
import type { DeliveryResult, RenderPlan } from '../core/connectors/core/cjs';
import type { MatrixTarget } from '../core/connectors/matrix/cjs';
import type { DeliverRequest } from '../core/kits/nest';
import type { ConversationRuntimeOptions } from '../conversationOptions';
import type { ConvChannelLinkEntity } from '../entities/ConvChannelLinkEntity';
import { withChannelDelivery } from '../host/channelDeliveryContext';
import { ConversationConnectors } from '../host/ConversationConnectors';
import { ConversationKeyService } from '../host/ConversationKeyService';
import { ConversationLinkService } from '../links/ConversationLinkService';
import { isOpaqueSubject } from '../links/ConversationMessageRefs';
import { CONVERSATION_DIRECTORY, CONVERSATION_LOG, CONVERSATION_OPTIONS, type ConversationDirectory, type ConversationLog, type ResolvedDelivery } from '../ports';
import { sameRef, traceChannel, type InboundChannel } from './inboundConstants';
import { InboundInstances } from './InboundInstances';
import { MatrixFleet } from './MatrixFleet';

/** Life of the delivery row of a text (it has no button). */
const TEXT_TTL_MS = 86_400_000;

/** The channels a person can be sent a text on (an inbound mailbox only receives: the notifier sends the mails). */
export type DeliveringChannel = Extract<InboundChannel, 'slack' | 'discord' | 'matrix'>;

/**
 * The code of a Matrix send refused BEFORE any call (permanent): the link holds no Matrix user id its keyed reference vouches for, so the room's other
 * member cannot be checked against the person. Never sent without the check.
 */
export const PEER_UNVERIFIED = 'PEER_UNVERIFIED';

/** The size of a text message, per channel: units a chunk, chunks (the profiles `slack`: 3000 × 3; `discord`: 2000 × 3, the connector's `CHUNK_TOO_LONG`; `matrix`: 8000 × 3). */
export interface TextLimits {
  chunkMax: number;
  chunksMax: number;
}

export const TEXT_LIMITS: Readonly<Record<DeliveringChannel, TextLimits>> = Object.freeze({ slack: { chunkMax: 3_000, chunksMax: 3 }, discord: { chunkMax: 2_000, chunksMax: 3 }, matrix: { chunkMax: 8_000, chunksMax: 3 } });

/** One text to one person on a linked channel (Slack, Discord, Matrix): a delivery of the module's registry, reserved under `(channel, instance, recipient, key)`. */
export interface ChannelTextSend {
  userId: number;
  channel: DeliveringChannel;
  /** The delivery key: the same key to the same person on the same instance goes once. */
  key: string;
  text: string;
  /** An opaque conversation id of the app (`msg:<id>`): with `replyRefs`, a reply to the sent messages finds it again (`conv_message_ref`). */
  conversationId?: string;
  /** Remember the sent messages under `conversationId` with this OPAQUE subject (an app's message id), for the replies. */
  replyRefs?: { subject?: string };
  /** The instance to prefer (a reply leaves through the instance that received the message); default: the person's oldest link on a running instance. */
  instance?: string;
}

export interface ChannelSendResult extends DeliveryResult {
  /** The instance it went through, or null when nothing could be sent. */
  instance: string | null;
}

/** A plain-text plan within a channel's limits (default Slack's: chunks of 3000 units at most, three at most; the last one cut with `…`). Pure. */
export function plainTextPlan(text: string, limits: TextLimits = TEXT_LIMITS.slack): RenderPlan {
  const { chunkMax, chunksMax } = limits;
  const chunks: string[] = [];
  let rest = text.trim();
  while (rest !== '' && chunks.length < chunksMax) {
    if (rest.length <= chunkMax) {
      chunks.push(rest);
      break;
    }
    if (chunks.length === chunksMax - 1) {
      chunks.push(`${rest.slice(0, chunkMax - 1)}…`);
      break;
    }
    const newline = rest.lastIndexOf('\n', chunkMax);
    const cut = newline >= chunkMax / 2 ? newline : chunkMax;
    chunks.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  return { markup: 'plain', chunks, buttons: [], fallbackReplies: [], attachments: [] };
}

let requestCounter = 0;

/**
 * Deliveries to a PERSON on a linked channel (lots C9.2, C9.3, C9.4: Slack and Discord direct messages — Discord's address is `user:<id>`, the connector opens
 * the direct message —, Matrix's the direct ROOM the person last wrote from, re-checked by the connector before each send, its other member against her VERIFIED Matrix user id: `verifiedPeerOf`): the module resolves where (the person's code link on a running instance,
 * the oldest first, or the instance asked; never an address the app or the update hands over) and delivers through its connector registry, under the same
 * reservation as every delivery (`conv_delivery`: one send per `(channel, instance, recipient, key)` even across processes), the sent messages remembered for
 * the replies when asked. The target is given to the delivery host for THIS call only (`withChannelDelivery`): the app's resolver is not involved. Never
 * throws for a channel failure: the result says it (a code). Trace `conversation.channel.<channel>.delivered` (codes, never an address or a text).
 */
@Injectable()
export class ConversationChannelDeliveries {
  constructor(
    private readonly instances: InboundInstances,
    private readonly links: ConversationLinkService,
    private readonly connectors: ConversationConnectors,
    @Inject(CONVERSATION_DIRECTORY) private readonly directory: ConversationDirectory,
    @Inject(CONVERSATION_OPTIONS) private readonly runtime: Pick<ConversationRuntimeOptions, 'participants'>,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
    /** The keyed-reference hasher: the Matrix user id a link's label claims is checked against the link's `sender_ref` before it is trusted. */
    private readonly keys: ConversationKeyService,
    /** Matrix's shared poll health: a send through an account known to be the wrong one is refused (RB3 L3). Absent: no such guard. */
    @Optional() private readonly matrixFleet?: MatrixFleet,
  ) {}

  /** Whether the person has a link on a running instance of `channel` (a channel « ready » for her). */
  async reachable(userId: number, channel: InboundChannel): Promise<boolean> {
    return (await this.addressOf(userId, channel)) !== null;
  }

  /** The person's link on a running instance (`preferred` first, else the oldest), or null. */
  async addressOf(userId: number, channel: InboundChannel, preferred?: string): Promise<{ instance: string; address: string } | null> {
    const link = await this.liveLink(userId, channel, preferred);
    return link === null ? null : { instance: link.instance, address: link.address };
  }

  private async liveLink(userId: number, channel: InboundChannel, preferred?: string): Promise<ConvChannelLinkEntity | null> {
    const live = (await this.links.linksOf(userId, channel)).filter((link) => this.instances.get(channel, link.instance) !== undefined);
    return live.find((candidate) => candidate.instance === preferred) ?? live[0] ?? null;
  }

  /**
   * The Matrix user id the linked person writes from, which the connector re-checks against the other member of her direct room at every send
   * (`MatrixTarget.peer`: `PEER_MISMATCH` when it is somebody else), or null when the link cannot vouch for one (the send is then refused: `PEER_UNVERIFIED`).
   * The link stores only a KEYED hash of the sender (`sender_ref`, not reversible) and the connector's `senderLabel` — the user id itself, kept when it
   * fits the 64-character `label` column — as a CANDIDATE: it is trusted only when its keyed reference (the very `refOf` the connector hashed the sender
   * with) equals the link's `sender_ref`. A label that was edited, masked, cut, absent (an id past 64 characters) or made under another key is no peer.
   */
  verifiedPeerOf(link: Pick<ConvChannelLinkEntity, 'label' | 'senderRef'>): string | null {
    const { label, senderRef } = link;
    if (label === null || label === '') return null;
    try {
      return sameRef(this.keys.refHasher().ref('matrix', label), senderRef) ? label : null;
    } catch {
      return null;
    }
  }

  async sendText(input: ChannelTextSend): Promise<ChannelSendResult> {
    const { channel, userId, key } = input;
    if (input.replyRefs?.subject !== undefined && !isOpaqueSubject(input.replyRefs.subject)) return this.done(channel, null, { status: 'failed', failure: 'permanent', code: 'SUBJECT_NOT_OPAQUE' });
    if (!(await this.directory.isActive(userId))) return this.done(channel, null, { status: 'skipped', code: 'INACTIVE' });
    const link = await this.liveLink(userId, channel, input.instance);
    if (link === null) return this.done(channel, null, { status: 'skipped', code: 'NO_LINK' });
    const target = { instance: link.instance, address: link.address };
    const plan = plainTextPlan(input.text, TEXT_LIMITS[channel]);
    if (plan.chunks.length === 0) return this.done(channel, target.instance, { status: 'skipped', code: 'NOTHING_TO_SEND' });
    const refused = channel === 'matrix' ? ((await this.matrixFleet?.sendRefusal(target.instance)) ?? null) : null;
    if (refused !== null) return this.done(channel, target.instance, { status: 'failed', failure: 'unauthorized', code: refused });
    // Matrix: fail CLOSED. No verified peer, no send (never a send without the connector's check of who the room's other member is).
    const peer = channel === 'matrix' ? this.verifiedPeerOf(link) : undefined;
    if (peer === null) return this.done(channel, target.instance, { status: 'failed', failure: 'permanent', code: PEER_UNVERIFIED });
    const recipient = this.runtime.participants.idOf(userId);
    requestCounter += 1;
    const request = { requestId: requestCounter, channel, recipient, key, edit: false, plan } as DeliverRequest;
    const delivery = this.deliveryOf(input, target, peer);
    try {
      const result = await withChannelDelivery({ channel, recipient, key, delivery }, () => this.connectors.registry.deliver(request));
      return this.done(channel, target.instance, result);
    } catch {
      return this.done(channel, target.instance, { status: 'failed', failure: 'transient', code: 'DELIVERY_THREW' });
    }
  }

  /** Where one send goes: the link's room (and, for Matrix, the verified peer the connector re-checks), the conversation, the instance. */
  private deliveryOf(input: ChannelTextSend, target: { instance: string; address: string }, peer: string | undefined): ResolvedDelivery {
    const conversationId = input.conversationId ?? `ch:${input.key}`.slice(0, 128);
    const place: MatrixTarget = { address: target.address, ...(peer === undefined ? {} : { peer }) };
    return {
      target: place,
      conversationId,
      cards: { conversationId },
      buttonsExpireAt: Date.now() + TEXT_TTL_MS,
      instance: target.instance,
      userId: input.userId,
      account: target.address,
      ...(input.replyRefs ? { replyRefs: input.replyRefs } : {}),
    };
  }

  private done(channel: InboundChannel, instance: string | null, result: DeliveryResult): ChannelSendResult {
    traceChannel(this.log, channel, 'delivered', result.status === 'sent' ? 'ok' : 'info', { status: result.status, ...(result.code === undefined ? {} : { code: result.code }), ...(instance === null ? {} : { instance }) });
    return { ...result, instance };
  }
}
