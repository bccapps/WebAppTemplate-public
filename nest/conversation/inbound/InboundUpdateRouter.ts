/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable, Optional } from '@nestjs/common';
import { resolvePress, type Connector, type IngestedUpdate, type PressResult } from '../core/connectors/core/cjs';
import { mailboxOf } from '../core/connectors/email/cjs';
import { ConversationCardResolver } from '../host/ConversationCardResolver';
import { ConversationConnectors } from '../host/ConversationConnectors';
import { ConversationKeyService } from '../host/ConversationKeyService';
import type { ConvChannelLinkEntity } from '../entities/ConvChannelLinkEntity';
import { ConversationLinkService } from '../links/ConversationLinkService';
import { ConversationMessageRefs, type MessageRefHit } from '../links/ConversationMessageRefs';
import { ConversationNotifyTargets } from '../notify/ConversationNotifyTargets';
import { CONVERSATION_DIRECTORY, CONVERSATION_LOG, type ConversationDirectory, type ConversationLog } from '../ports';
import { connectorTracerOf } from '../telegram/connectorTracer';
import { ConversationReadReceipts, type InboundReceipt } from './ConversationReadReceipts';
import { DiscordSalons, isSalonAddress } from './DiscordSalons';
import { WhatsAppWindows } from './whatsappWindows';
import { linkCodeOf, linkCodesIn, REDELIVERY_DEDUPED_CHANNELS, sameRef, traceChannel, type InboundChannel } from './inboundConstants';
import { InboundInstances, serves } from './InboundInstances';
import { CONVERSATION_INBOUND_OPTIONS, type InboundRuntimeOptions } from './inboundOptions';
import { SeenUpdates } from './seenUpdates';

export type InboundPress = Extract<IngestedUpdate, { type: 'press' }>;
export type InboundMessage = Extract<IngestedUpdate, { type: 'inbound' }>;

/**
 * Who sent an update, as the HOST knows it (never as the update claims it, DP-1): `code` = a link the person made with a one-time code shown in her
 * session and sent from that account to THIS instance; `verified` = (e-mail only, a reply only) the person a replied-to mail was sent to, whose VERIFIED
 * address (`conv_notify_target`, else the directory's) is exactly the sender's — the relay vouched for the `From` (DMARC pass). `address`: where to answer her in private.
 */
export interface InboundIdentity {
  userId: number;
  source: 'code' | 'verified';
  linkId: string | null;
  address: string;
  /** Discord: the salon the update came from, one of this very person's (`DiscordSalons`); absent = the direct message. */
  place?: string;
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
  /** The card a press names, resolved for THIS instance (signature, expiry, account, conversation and message checked); `{ ok: false, code }` otherwise. */
  resolvePress(update: InboundPress): Promise<PressResult>;
}

/** An app's reaction to an update of a webhook channel. Return true when it is handled (the chain stops). A throw is isolated (traced, the next update runs). */
export interface InboundUpdateHandler {
  handle(update: IngestedUpdate, context: InboundUpdateContext): Promise<boolean> | boolean;
}

export type InboundVerdict = 'handled' | 'unhandled' | 'failed';

/** At most one trace an hour and bot for the messages of channels that are not the app's: a server the bot was invited to may be as chatty as it likes. */
export const UNKNOWN_SALON_TRACE_MS = 3_600_000;

const senderRefOf = (update: IngestedUpdate): string | undefined =>
  update.type === 'inbound' ? update.inbound.sender.ref : update.type === 'press' ? update.envelope.sender.ref : undefined;

/** Where an update asks to be answered, when it is one a person made. */
const answerAddressOf = (update: IngestedUpdate): string | undefined => (update.type === 'inbound' || update.type === 'press' ? update.reply?.address : undefined);

/** Longest address a link keeps (`conv_channel_link.address`: 254 characters since 2026-12-01, was 64). */
export const LINK_ADDRESS_MAX = 254;
/** Longest label a link keeps (`conv_channel_link.label`: 320 characters since 2026-12-01, was 64): a Matrix user id (255 characters at most) or an e-mail address fits. */
export const LINK_LABEL_MAX = 320;

/** The text a link attempt is read from: a message's text, or a command's arguments (Slack `/agenthub link <code>`). */
function attemptTextOf(update: InboundMessage): string | null {
  const { input } = update.inbound;
  if (input.type === 'text') return input.text;
  if (input.type === 'command') return input.args.join(' ');
  return null;
}

/** The link code an inbound message (or command) is, or null. */
function linkAttemptOf(update: InboundMessage): string | null {
  const text = attemptTextOf(update);
  return text === null ? null : linkCodeOf(text);
}

/**
 * The label a new link keeps (for its owner's linking screen): an e-mail link its address (« which mailbox »); a WhatsApp or a Signal link NONE (lots C9.5, C9.6:
 * the only facts are a phone number or an ACI — the address, never shown — and a profile name the person chose, which is neither needed nor kept); any other channel
 * the sender's label when the channel gives one, never one past the column (`LINK_LABEL_MAX`, 320: a Matrix user id of 255 characters at most fits; a longer one is left
 * off rather than cut). Pure.
 */
export function labelOf(channel: InboundChannel, address: string, senderLabel: string | undefined): { label?: string } {
  if (channel === 'whatsapp' || channel === 'signal') return {};
  if (channel === 'email') return { label: address };
  return senderLabel === undefined || senderLabel.length > LINK_LABEL_MAX ? {} : { label: senderLabel };
}

/**
 * The module's handler, always first: an inbound message (or command) that IS a link code (`linkCodeOf`: the code alone, or `link <code>`) is consumed by
 * the link service whatever the outcome — the app's handlers never see a code, no trace names it. The answer to the person is the app's
 * (`ConversationLinkListeners`). The sender's keyed reference is the connector's (`sender.ref`), the address the one the channel says to answer.
 * Discord without codes (`inbound.discordCodes: false`): nothing written there links anybody.
 */
@Injectable()
export class InboundLinkCodeHandler implements InboundUpdateHandler {
  constructor(
    private readonly links: ConversationLinkService,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
    @Optional() @Inject(CONVERSATION_INBOUND_OPTIONS) private readonly options?: Pick<InboundRuntimeOptions, 'discordCodes'>,
  ) {}

  async handle(update: IngestedUpdate, context: InboundUpdateContext): Promise<boolean> {
    if (update.type !== 'inbound' || (context.channel === 'discord' && this.options?.discordCodes === false)) return false;
    const code = linkAttemptOf(update);
    const address = update.reply?.address;
    if (code === null || address === undefined) return false;
    if (address.length > LINK_ADDRESS_MAX) {
      // `conv_channel_link.address` holds 254 characters (the e-mail label, 320, always fits): a longer address is never linked (nothing truncated, the code stays unspent).
      traceChannel(this.log, context.channel, 'inbound', 'info', { code: 'LINK_ADDRESS_TOO_LONG', instance: context.instance });
      return true;
    }
    await this.links.redeem({
      channel: context.channel,
      instance: context.instance,
      code,
      senderRef: update.inbound.sender.ref,
      address,
      ...labelOf(context.channel, address, update.senderLabel),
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
  private readonly seen = new SeenUpdates();
  /** Bot → until when its unknown salons are not traced again. */
  private readonly unknownSalonQuiet = new Map<string, number>();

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
    /** WhatsApp (lot C9.5): where the 24-hour window of each person is noted as her messages arrive. Absent: nothing is noted (the connector then never knows a window). */
    @Optional() private readonly windows?: WhatsAppWindows,
    /** Discord: whose each channel of a server is. Absent: nobody's (nothing written in a server is handled). */
    @Optional() private readonly salons?: DiscordSalons,
    /** The read receipts of the channels that give them. Absent: they are ignored. */
    @Optional() private readonly receipts?: ConversationReadReceipts,
    /** Discord: whose own each bot is. Absent: nobody's. */
    @Optional() private readonly instances?: InboundInstances,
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
      resolvePress: async (update) => {
        const result = await resolvePress(connector, { envelope: update.envelope, data: update.data, origin: update.origin }, { codec: this.connectors.codec, resolver: this.cards.forChannel(channel, instance), now, tracer });
        traceChannel(this.log, channel, 'inbound', result.ok ? 'ok' : 'info', { code: result.ok === false ? `PRESS_${result.code}` : 'PRESS', instance });
        return result;
      },
    };
  }

  /**
   * Runs the chain on one update. Discord's salons are judged before anything else (`salonVerdict`): what a stranger writes in a server never reaches a handler, nor the memory
   * of seen updates (which it could otherwise empty of the others'). A redelivered update of a channel that leaves its dedupe to the host (`REDELIVERY_DEDUPED_CHANNELS`: WhatsApp, Signal, Discord) is
   * acknowledged as `handled` (traced `DUPLICATE_UPDATE`) before anything else runs. WhatsApp then notes the sender's 24-hour window (in memory, before any
   * handler: an answer to this very message is within it; on her link BEFORE the chain too, so a long handler never delays it, and again after it for a link
   * the chain just made), whatever the verdict. A handler that throws (or overruns) ends the chain as `failed` (traced by code, never by message; the update
   * is then forgotten, so its redelivery runs again).
   */
  async dispatch(update: IngestedUpdate, context: InboundUpdateContext): Promise<InboundVerdict> {
    if (update.type === 'receipt') return this.receiptVerdict(update, context);
    const refused = await this.salonVerdict(update, context);
    if (refused !== null) return refused;
    const ref = this.redeliveryRefOf(update, context);
    if (ref !== undefined && this.seen.markOrSeen(context.instance, ref, context.now)) {
      traceChannel(this.log, context.channel, 'inbound', 'info', { code: 'DUPLICATE_UPDATE', instance: context.instance });
      return 'handled';
    }
    this.noteWindow(update, context);
    const known = await this.touchLink(update, context);
    const verdict = await this.runHandlers(update, context);
    if (verdict === 'failed' && ref !== undefined) this.seen.forget(context.instance, ref);
    if (!known && verdict === 'handled') await this.touchLink(update, context);
    return verdict;
  }

  /** A read receipt is no message: it goes to `ConversationReadReceipts` alone, never to a handler. Isolated and bounded like one. */
  private async receiptVerdict(update: InboundReceipt, context: InboundUpdateContext): Promise<InboundVerdict> {
    try {
      await this.within(this.receipts?.handle(update, context.channel, context.instance) ?? Promise.resolve());
      return 'handled';
    } catch (error) {
      return this.failedBy(error, context);
    }
  }

  /** The stable reference a redelivery of this update carries, for a channel that leaves its dedupe to the host; else undefined. */
  private redeliveryRefOf(update: IngestedUpdate, context: InboundUpdateContext): string | undefined {
    if (!REDELIVERY_DEDUPED_CHANNELS.has(context.channel)) return undefined;
    if (update.type === 'inbound') return update.inbound.updateRef;
    return update.type === 'press' ? update.envelope.updateRef : undefined;
  }

  /**
   * Discord: `handled`, in SILENCE, for what comes from a channel of a server and is not its own person's (`salonRefusalOf`); null = the chain may run. A judgement that fails or
   * overruns is `failed`: never run on a doubt.
   */
  private async salonVerdict(update: IngestedUpdate, context: InboundUpdateContext): Promise<InboundVerdict | null> {
    const salon = answerAddressOf(update);
    if (context.channel !== 'discord' || salon === undefined || !isSalonAddress(salon)) return null;
    try {
      const code = await this.within(this.salonRefusalOf(update, context.instance, salon));
      if (code === null) return null;
      if (code !== 'UNKNOWN_SALON' || this.unknownSalonTraced(context)) traceChannel(this.log, context.channel, 'inbound', 'info', { code, instance: context.instance });
      return 'handled';
    } catch (error) {
      return this.failedBy(error, context);
    }
  }

  /**
   * Why an update of `salon` is nobody's to handle, or null. A link code is never redeemed there, whoever's channel it is and wherever it stands in the text: others may read it, so it is cancelled. A salon obeys the ONE person it was
   * opened for, from an account she linked to this bot, while her own is active. A press names its channel whether or not it is the direct message's: one that is no
   * salon of the app's goes on (the button itself says who may press it, and where).
   */
  private async salonRefusalOf(update: IngestedUpdate, instance: string, salon: string): Promise<string | null> {
    if (update.type === 'inbound' && (await this.showsCode(update, instance))) return 'LINK_CODE_IN_SALON';
    const owner = await this.salonOwnerOf(instance, salon);
    if (owner === null) return update.type === 'press' ? null : 'UNKNOWN_SALON';
    const link = await this.links.linkOfSender('discord', instance, senderRefOf(update) ?? '');
    if (link?.userId !== owner || !this.serves(instance, owner)) return 'NOT_SALON_OWNER';
    return (await this.directory.isActive(owner)) ? null : 'INACTIVE';
  }

  /** Whether a message of a server is a link code, or shows a live one: cancelled either way. A word that only looks like one is a word like any other. */
  private async showsCode(update: InboundMessage, instance: string): Promise<boolean> {
    const live = await this.links.cancelCodes({ channel: 'discord', instance, codes: linkCodesIn(attemptTextOf(update) ?? '') });
    return live || linkAttemptOf(update) !== null;
  }

  private async salonOwnerOf(instance: string, salon: string): Promise<number | null> {
    return (await this.salons?.ownerOf(instance, salon)) ?? null;
  }

  private unknownSalonTraced({ instance, now }: InboundUpdateContext): boolean {
    if (now < (this.unknownSalonQuiet.get(instance) ?? 0)) return false;
    this.unknownSalonQuiet.set(instance, now + UNKNOWN_SALON_TRACE_MS);
    return true;
  }

  private failedBy(error: unknown, context: InboundUpdateContext): InboundVerdict {
    traceChannel(this.log, context.channel, 'inbound', 'violation', { code: error instanceof HandlerTimeout ? 'HANDLER_TIMEOUT' : 'HANDLER_FAILED', instance: context.instance });
    return 'failed';
  }

  private async runHandlers(update: IngestedUpdate, context: InboundUpdateContext): Promise<InboundVerdict> {
    for (const handler of [...this.handlers]) {
      try {
        if (await this.within(Promise.resolve(handler.handle(update, context)))) return 'handled';
      } catch (error) {
        return this.failedBy(error, context);
      }
    }
    traceChannel(this.log, context.channel, 'inbound', 'info', { code: 'UNHANDLED', instance: context.instance, kind: update.type });
    return 'unhandled';
  }

  /** WhatsApp, an inbound message: the sender's window opens at the host's receive time (the connector's `t`; a replay can only renew a window she opened). */
  private noteWindow(update: IngestedUpdate, context: InboundUpdateContext): void {
    if (context.channel !== 'whatsapp' || update.type !== 'inbound' || update.reply?.address === undefined) return;
    this.windows?.note(context.instance, update.reply.address, context.now);
  }

  /**
   * WhatsApp: records the same time on the sender's link (shared across processes: a delivery in another one reads it). True when a link of the sender
   * existed (and was brought up to date). A failure is traced, never thrown.
   */
  private async touchLink(update: IngestedUpdate, context: InboundUpdateContext): Promise<boolean> {
    if (context.channel !== 'whatsapp' || update.type !== 'inbound') return false;
    try {
      return await this.links.touchInbound(context.channel, context.instance, update.inbound.sender.ref, context.now);
    } catch {
      traceChannel(this.log, context.channel, 'inbound', 'info', { code: 'WINDOW_NOT_RECORDED', instance: context.instance });
      return false;
    }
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
    const answerTo = answerAddressOf(update);
    if (link !== null && channel === 'discord') return this.discordIdentity(instance, update, link, answerTo);
    if (link !== null) return { userId: link.userId, source: 'code', linkId: link.id, address: await this.currentAddress(channel, instance, link, answerTo) };
    if (channel !== 'email' || update.type !== 'inbound' || answerTo === undefined || update.replyToRef === undefined) return null;
    return this.verifiedReplier(instance, update, ref, answerTo);
  }

  /** Discord: a bot that has an owner knows nobody else, whatever link remains. */
  private serves(instance: string, userId: number): boolean {
    return this.instances === undefined || serves(this.instances.get('discord', instance), userId);
  }

  /**
   * Discord: a linked person keeps her own address (one private conversation, known to the host by it) wherever she writes from; `place` is the salon, when it is hers. In a salon
   * that is not (which `dispatch` never lets through) she is nobody.
   */
  private async discordIdentity(instance: string, update: IngestedUpdate, link: ConvChannelLinkEntity, answerTo: string | undefined): Promise<InboundIdentity | null> {
    if (!this.serves(instance, link.userId)) return null;
    const identity: InboundIdentity = { userId: link.userId, source: 'code', linkId: link.id, address: link.address };
    if (answerTo === undefined || !isSalonAddress(answerTo)) return identity;
    const owner = await this.salonOwnerOf(instance, answerTo);
    if (owner === link.userId) return { ...identity, place: answerTo };
    return owner === null && update.type === 'press' ? identity : null;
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
