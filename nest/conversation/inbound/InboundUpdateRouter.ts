/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import { resolvePress, type Connector, type IngestedUpdate, type PressResult } from '../core/connectors/core/cjs';
import { mailboxOf } from '../core/connectors/email/cjs';
import { ConversationCardResolver } from '../host/ConversationCardResolver';
import { ConversationConnectors } from '../host/ConversationConnectors';
import { ConversationKeyService } from '../host/ConversationKeyService';
import type { ConvChannelLinkEntity } from '../entities/ConvChannelLinkEntity';
import { ConversationLinkService } from '../links/ConversationLinkService';
import { ConversationMessageRefs, LAST_SENT_WINDOW_MS, type MessageRefHit } from '../links/ConversationMessageRefs';
import { ConversationNotifyTargets } from '../notify/ConversationNotifyTargets';
import { CONVERSATION_DIRECTORY, CONVERSATION_LOG, type ConversationDirectory, type ConversationLog } from '../ports';
import { connectorTracerOf } from '../telegram/connectorTracer';
import { linkCodeOf, traceChannel, type InboundChannel } from './inboundConstants';
import { CONVERSATION_INBOUND_OPTIONS, type InboundRuntimeOptions } from './inboundOptions';

export type InboundPress = Extract<IngestedUpdate, { type: 'press' }>;
export type InboundMessage = Extract<IngestedUpdate, { type: 'inbound' }>;

/**
 * Who sent an update, as the HOST knows it (never as the update claims it, DP-1): `code` = a link the person made with a one-time code shown in her
 * session and sent from that account to THIS instance; `verified` = (e-mail only, a reply only) the person a replied-to mail was sent to, whose VERIFIED
 * address (`conv_notify_target`, else the directory's) is exactly the sender's — the relay vouched for the `From` (DMARC pass). `address`: where to answer.
 */
export interface InboundIdentity {
  userId: number;
  source: 'code' | 'verified';
  linkId: string | null;
  address: string;
}

/** What a handler gets with an update: the instance it came through and the host's helpers, bound to THAT instance. */
export interface InboundUpdateContext {
  readonly channel: InboundChannel;
  readonly instance: string;
  /** The instance's connector: answer a press (`acknowledge`), reply in the conversation (`execute`). */
  readonly connector: Connector;
  /** The route the call came on (`events`, `interactivity`, `commands`, `mail`). */
  readonly route: string;
  /** Host ms when the call was received. */
  readonly now: number;
  /** Who sent it (see `InboundIdentity`), or null: an unknown sender is never anyone. */
  identityOf(update: IngestedUpdate): Promise<InboundIdentity | null>;
  /** The conversation of the message an inbound replies to, when the hub sent it to `userId` through THIS instance (`conv_message_ref`); else null. */
  replyTargetOf(update: InboundMessage, userId: number): Promise<MessageRefHit | null>;
  /**
   * The conversation of the LAST message the hub sent `userId` through THIS instance and remembered (`replyRefs`), else null (lot C9.3): for a channel
   * whose replies cannot name the message they answer (a Discord command). The app decides whether a command is such a reply.
   */
  lastSentTo(userId: number): Promise<MessageRefHit | null>;
  /** The card a press names, resolved for THIS instance (signature, expiry, account, conversation and message checked); `{ ok: false, code }` otherwise. */
  resolvePress(update: InboundPress): Promise<PressResult>;
}

/** An app's reaction to an update of a webhook channel. Return true when it is handled (the chain stops). A throw is isolated (traced, the next update runs). */
export interface InboundUpdateHandler {
  handle(update: IngestedUpdate, context: InboundUpdateContext): Promise<boolean> | boolean;
}

export type InboundVerdict = 'handled' | 'unhandled' | 'failed';

const senderRefOf = (update: IngestedUpdate): string | undefined =>
  update.type === 'inbound' ? update.inbound.sender.ref : update.type === 'press' ? update.envelope.sender.ref : undefined;

const sameRef = (a: string, b: string): boolean => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};

/** Longest address a link keeps (`conv_channel_link.address`, `label`: 64 characters). */
export const LINK_ADDRESS_MAX = 64;

/** The text a link attempt is read from: a message's text, or a command's arguments (Slack `/agenthub link <code>`). */
function attemptTextOf(update: InboundMessage): string | null {
  const { input } = update.inbound;
  if (input.type === 'text') return input.text;
  if (input.type === 'command') return input.args.join(' ');
  return null;
}

/**
 * The module's handler, always first: an inbound message (or command) that IS a link code (`linkCodeOf`: the code alone, or `link <code>`) is consumed by
 * the link service whatever the outcome — the app's handlers never see a code, no trace names it. The answer to the person is the app's
 * (`ConversationLinkListeners`). The sender's keyed reference is the connector's (`sender.ref`), the address the one the channel says to answer.
 */
@Injectable()
export class InboundLinkCodeHandler implements InboundUpdateHandler {
  constructor(
    private readonly links: ConversationLinkService,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
  ) {}

  async handle(update: IngestedUpdate, context: InboundUpdateContext): Promise<boolean> {
    if (update.type !== 'inbound') return false;
    const text = attemptTextOf(update);
    const code = text === null ? null : linkCodeOf(text);
    const address = update.reply?.address;
    if (code === null || address === undefined) return false;
    if (address.length > LINK_ADDRESS_MAX) {
      // `conv_channel_link.address` (and the e-mail label) hold 64 characters: a longer address is never linked (nothing truncated, the code stays unspent).
      traceChannel(this.log, context.channel, 'inbound', 'info', { code: 'LINK_ADDRESS_TOO_LONG', instance: context.instance });
      return true;
    }
    await this.links.redeem({
      channel: context.channel,
      instance: context.instance,
      code,
      senderRef: update.inbound.sender.ref,
      address,
      // An e-mail link shows its address to its owner (« which mailbox »); a Slack one its label when the channel gives one (never one past the column: a Matrix
      // account id may be 255 characters, the label holds 64 — such a link has no label rather than a cut one).
      ...(context.channel === 'email' ? { label: address } : update.senderLabel === undefined || update.senderLabel.length > LINK_ADDRESS_MAX ? {} : { label: update.senderLabel }),
      ...(update.lang === undefined ? {} : { lang: update.lang }),
    });
    return true;
  }
}

/**
 * The handlers of the webhook channels (lots C9.1, C9.2): the module's link-code handler first, then the app's (`register`), each update in turn (one
 * instance's updates in arrival order: `InboundWebhooks` queues them). Identity: a code link of THIS instance (`conv_channel_link`), or for an e-mail reply
 * the verified address of the person the replied-to mail went to — nothing the update declares. A handler that throws or overruns its time is isolated.
 */
@Injectable()
export class InboundUpdateRouter {
  private readonly handlers: InboundUpdateHandler[] = [];

  constructor(
    linkCodes: InboundLinkCodeHandler,
    private readonly links: ConversationLinkService,
    private readonly refs: ConversationMessageRefs,
    private readonly targets: ConversationNotifyTargets,
    private readonly keys: ConversationKeyService,
    private readonly connectors: ConversationConnectors,
    private readonly cards: ConversationCardResolver,
    @Inject(CONVERSATION_DIRECTORY) private readonly directory: ConversationDirectory,
    @Inject(CONVERSATION_INBOUND_OPTIONS) private readonly options: InboundRuntimeOptions,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
  ) {
    this.handlers.push(linkCodes);
  }

  /** Adds an app handler after the module's; returns the function that removes it. */
  register(handler: InboundUpdateHandler): () => void {
    this.handlers.push(handler);
    return () => {
      const at = this.handlers.indexOf(handler);
      if (at > 0) this.handlers.splice(at, 1);
    };
  }

  contextFor(channel: InboundChannel, connector: Connector, route: string, now: number): InboundUpdateContext {
    const { instance } = connector;
    const tracer = connectorTracerOf(this.log);
    return {
      channel,
      instance,
      connector,
      route,
      now,
      identityOf: (update) => this.identityOf(channel, instance, update),
      replyTargetOf: (update, userId) => this.replyTargetOf(channel, instance, update, userId),
      lastSentTo: async (userId) => (await this.refs.latestFor(channel, instance, userId, { now, maxAgeMs: LAST_SENT_WINDOW_MS })) ?? null,
      resolvePress: async (update) => {
        const result = await resolvePress(connector, { envelope: update.envelope, data: update.data, origin: update.origin }, { codec: this.connectors.codec, resolver: this.cards.forChannel(channel, instance), now, tracer });
        traceChannel(this.log, channel, 'inbound', result.ok ? 'ok' : 'info', { code: result.ok === false ? `PRESS_${result.code}` : 'PRESS', instance });
        return result;
      },
    };
  }

  /** Runs the chain on one update. A handler that throws (or overruns) ends it as `failed` (traced by code, never by message). */
  async dispatch(update: IngestedUpdate, context: InboundUpdateContext): Promise<InboundVerdict> {
    for (const handler of [...this.handlers]) {
      try {
        if (await this.within(Promise.resolve(handler.handle(update, context)))) return 'handled';
      } catch (error) {
        traceChannel(this.log, context.channel, 'inbound', 'violation', { code: error instanceof HandlerTimeout ? 'HANDLER_TIMEOUT' : 'HANDLER_FAILED', instance: context.instance });
        return 'failed';
      }
    }
    traceChannel(this.log, context.channel, 'inbound', 'info', { code: 'UNHANDLED', instance: context.instance, kind: update.type });
    return 'unhandled';
  }

  private within<T>(work: Promise<T>): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new HandlerTimeout()), this.options.handlerTimeoutMs);
      timer.unref?.();
    });
    return Promise.race([work, deadline]).finally(() => clearTimeout(timer));
  }

  private async identityOf(channel: InboundChannel, instance: string, update: IngestedUpdate): Promise<InboundIdentity | null> {
    const ref = senderRefOf(update);
    if (ref === undefined) return null;
    const link = await this.links.linkOfSender(channel, instance, ref);
    const answerTo = update.type === 'inbound' || update.type === 'press' ? update.reply?.address : undefined;
    if (link !== null) return { userId: link.userId, source: 'code', linkId: link.id, address: await this.currentAddress(channel, instance, link, answerTo) };
    if (channel !== 'email' || update.type !== 'inbound' || answerTo === undefined || update.replyToRef === undefined) return null;
    return this.verifiedReplier(instance, update, ref, answerTo);
  }

  /**
   * Where to answer a linked person: the conversation the update came from. Matrix only (lot C9.4): a direct room is not stable like a Slack channel or a
   * Discord user (the person may start a new one with the bot), so the link's address FOLLOWS the room a linked sender writes from — the connector only
   * reads a room whose two members are the bot and that very sender, and the link is the sender's own (the keyed reference matched), so no one else can
   * move it. The deliveries to her then go where she last wrote.
   */
  private async currentAddress(channel: InboundChannel, instance: string, link: ConvChannelLinkEntity, answerTo: string | undefined): Promise<string> {
    if (answerTo === undefined || answerTo === link.address) return link.address;
    if (channel !== 'matrix' || answerTo.length > LINK_ADDRESS_MAX) return answerTo;
    if (await this.links.moveAddress(link.id, answerTo)) traceChannel(this.log, channel, 'inbound', 'info', { code: 'LINK_ADDRESS_MOVED', instance });
    return answerTo;
  }

  /**
   * E-mail only: the person the replied-to mail was SENT to (`conv_message_ref`, recorded by the delivery after `sent`), when her verified address hashes to
   * exactly the sender's keyed reference (the same `refOf` the connector used). Anyone else writing from another address, or a reply to a mail the hub never
   * sent, is nobody.
   */
  private async verifiedReplier(instance: string, update: InboundMessage, ref: string, address: string): Promise<InboundIdentity | null> {
    const hit = await this.refs.lookup('email', instance, update.replyToRef as string);
    if (hit === undefined || hit.userId === null) return null;
    const verified = await this.verifiedAddressOf(hit.userId);
    const mailbox = verified === null ? null : mailboxOf(verified);
    if (mailbox === null || !sameRef(this.keys.refHasher().ref('email', mailbox.normalized), ref)) return null;
    if (!(await this.directory.isActive(hit.userId))) return null;
    return { userId: hit.userId, source: 'verified', linkId: null, address };
  }

  private async verifiedAddressOf(userId: number): Promise<string | null> {
    const target = await this.targets.get(userId, 'email');
    if (target?.verified === true) return target.address;
    return (await this.directory.verifiedEmailOf?.(userId)) ?? null;
  }

  private async replyTargetOf(channel: InboundChannel, instance: string, update: InboundMessage, userId: number): Promise<MessageRefHit | null> {
    if (update.replyToRef === undefined) return null;
    const hit = await this.refs.lookup(channel, instance, update.replyToRef);
    return hit !== undefined && hit.userId === userId ? hit : null;
  }
}

class HandlerTimeout extends Error {
  constructor() {
    super('HANDLER_TIMEOUT');
    this.name = 'HandlerTimeout';
  }
}
