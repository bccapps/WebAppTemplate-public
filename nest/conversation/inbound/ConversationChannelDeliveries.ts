/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable, Optional } from '@nestjs/common';
import type { DeliveryResult, RenderAttachment, RenderButton, RenderPlan } from '../core/connectors/core/cjs';
import type { MatrixTarget } from '../core/connectors/matrix/cjs';
import { userRawId as signalUserRawId } from '../core/connectors/signal/cjs';
import { OUTSIDE_WINDOW, userRawId } from '../core/connectors/whatsapp/cjs';
import type { DeliverRequest } from '../core/kits/nest';
import type { ActionStyle } from '../core/types';
import type { ConversationRuntimeOptions } from '../conversationOptions';
import type { ConvChannelLinkEntity } from '../entities/ConvChannelLinkEntity';
import { withChannelDelivery } from '../host/channelDeliveryContext';
import { ConversationConnectors } from '../host/ConversationConnectors';
import { ConversationKeyService } from '../host/ConversationKeyService';
import { ConversationLinkRefusals } from '../links/ConversationLinkRefusals';
import { ConversationLinkService } from '../links/ConversationLinkService';
import { isLinkRefusalCode } from '../links/linkListeners';
import { isOpaqueSubject } from '../links/ConversationMessageRefs';
import { CONVERSATION_DIRECTORY, CONVERSATION_LOG, CONVERSATION_OPTIONS, type ConversationDirectory, type ConversationLog, type ResolvedDelivery } from '../ports';
import { sameRef, traceChannel, type InboundChannel } from './inboundConstants';
import { DiscordFleet } from './DiscordFleet';
import { DiscordSalons } from './DiscordSalons';
import { InboundInstances, serves } from './InboundInstances';
import { MatrixFleet } from './MatrixFleet';
import { WhatsAppWindows, windowOpen } from './whatsappWindows';

/** Life of the delivery row of a text (it has no button). */
const TEXT_TTL_MS = 86_400_000;

/** The channels a person can be sent a text on (an inbound mailbox only receives: the notifier sends the mails). */
/** The word of the daemon's captcha challenge (`PROOF_REQUIRED`): the account is rate limited until an operator solves it, so every delivery it blocks is a violation the operator must see, never an `info`. */
const SIGNAL_CHALLENGE = 'PROOF_REQUIRED';

export type DeliveringChannel = Extract<InboundChannel, 'slack' | 'discord' | 'matrix' | 'whatsapp' | 'signal'>;

/**
 * The code of a Matrix send refused BEFORE any call (permanent): the link holds no Matrix user id its keyed reference vouches for, so the room's other
 * member cannot be checked against the person. Never sent without the check.
 */
export const PEER_UNVERIFIED = 'PEER_UNVERIFIED';

/**
 * The code of a WhatsApp send refused BEFORE any call (permanent, lot C9.5): the person's 24-hour customer-service window is closed or unknown — her last
 * message to the business number is a day old or more, or the hub never recorded one. Only an approved template could go out then (not in this lot); the
 * connector's own refusal and Meta's `131047` carry the same code.
 */
export { OUTSIDE_WINDOW };

/** The size of a text message, per channel: units a chunk, chunks (the profiles `slack`: 3000 × 3; `discord`: 2000 × 3, the connector's `CHUNK_TOO_LONG`; `matrix`: 8000 × 3; `whatsapp`: 4096 × 3, kept at 4000; `signal`: 2000 × 3, the connector's `CHUNK_TOO_LONG`). */
export interface TextLimits {
  chunkMax: number;
  chunksMax: number;
}

export const TEXT_LIMITS: Readonly<Record<DeliveringChannel, TextLimits>> = Object.freeze({ slack: { chunkMax: 3_000, chunksMax: 3 }, discord: { chunkMax: 2_000, chunksMax: 3 }, matrix: { chunkMax: 8_000, chunksMax: 3 }, whatsapp: { chunkMax: 4_000, chunksMax: 3 }, signal: { chunkMax: 2_000, chunksMax: 3 } });

/** Whether a delivery row's channel is one this service writes to. */
export const isDeliveringChannel = (channel: string): channel is DeliveringChannel => Object.hasOwn(TEXT_LIMITS, channel);

/** One text to one person on a linked channel (Slack, Discord, Matrix, WhatsApp): a delivery of the module's registry, reserved under `(channel, instance, recipient, key)`. */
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
  /** One of the person's OWN linked addresses, exactly (the chat she wrote from, when she linked several accounts): never another one, `NO_LINK` when it is no longer hers. */
  address?: string;
  /**
   * Discord only: one of the person's OWN salons, to write there instead of her direct message (`DiscordSalons`); any other channel: `NO_SALON`, nothing sent. Her link still decides
   * whether anything leaves. A person who linked several accounts: name with `address` the one that owns the server (a card obeys that account alone).
   */
  salon?: string;
  /** Files the app's file port reads (`inbound.files`): sent by the channels that upload (Discord), left out by the others (`ATTACHMENTS_SKIPPED`). */
  attachments?: readonly RenderAttachment[];
  /** Without a sound where the channel can (Discord, Matrix; the others send as usual): the copy of what the person reads elsewhere. */
  silent?: boolean;
}

/** The channels a card with buttons may be sent on: its connector signs and reads presses, and its press rule says where a press must come from. */
export type CardChannel = Extract<DeliveringChannel, 'discord'>;

export interface ChannelCardButton {
  label: string;
  style?: ActionStyle;
  /** The row it is on, from 0 (default: one button per row). More rows than the channel holds are laid out again, the order kept. */
  row?: number;
}

/** A card with signed buttons to one person, or its redraw (`edit`). */
export interface ChannelCardSend {
  userId: number;
  channel: CardChannel;
  /** The card's own conversation (an opaque id of the app): the delivery key too, so a card is sent once and an `edit` finds the messages it went out as. */
  conversationId: string;
  /** The opaque id a press and a reply hand back (`ResolvedCard.card`, `MessageRefHit.subject`). */
  messageId: string;
  text: string;
  /** In order: a press comes back with the index of its button in this list. Empty = none (a closed card). */
  buttons: readonly ChannelCardButton[];
  /** Host ms after which the buttons stop working. */
  expiresAt: number;
  edit: boolean;
  /** The instance, exactly (never another one the person is linked on: a card is edited where it was sent); absent, with a first send: her oldest live link. */
  instance?: string;
  /** One of her own linked addresses, exactly (see `ChannelTextSend.address`). */
  address?: string;
  /** One of her own salons (see `ChannelTextSend.salon`); an `edit` redraws the messages where they are. */
  salon?: string;
}

/** Messages of one account of a channel to mark as read elsewhere (`sent_refs` of their deliveries). */
export interface ChannelSeenMark {
  userId: number;
  channel: DeliveringChannel;
  instance: string;
  refs: readonly string[];
}

export interface ChannelSendResult extends DeliveryResult {
  /** The instance it went through, or null when nothing could be sent. */
  instance: string | null;
}

/** Discord's keyboard: 5 rows of 5 buttons (the connector refuses more: `BAD_BUTTONS`). */
const CARD_ROWS = 5;
const CARD_ROW_BUTTONS = 5;

/**
 * The rows of a card's buttons within Discord's limits: as asked when they fit, else spread evenly in order (12 rows of one become 4 rows of 3). The
 * connector starts a row at each CHANGE of number, so a number that comes back later is one more row. Pure.
 */
export function cardRowsOf(buttons: readonly ChannelCardButton[]): number[] {
  const asked = buttons.map((button, index) => button.row ?? index);
  const lengths: number[] = [];
  asked.forEach((row, index) => (index > 0 && asked[index - 1] === row ? (lengths[lengths.length - 1] += 1) : lengths.push(1)));
  if (lengths.length <= CARD_ROWS && lengths.every((length) => length <= CARD_ROW_BUTTONS)) return asked;
  const perRow = Math.max(1, Math.ceil(buttons.length / CARD_ROWS));
  return buttons.map((_, index) => Math.floor(index / perRow));
}

/** A card's plan: its text, then its buttons, each the action of index `i` of part 0 (what a press names). Pure. */
export function cardTextPlan(text: string, buttons: readonly ChannelCardButton[], limits: TextLimits): RenderPlan {
  const rows = cardRowsOf(buttons);
  const rendered: RenderButton[] = buttons.map((button, index) => ({ id: `a${index}`, label: button.label, style: button.style ?? 'neutral', row: rows[index], source: { type: 'part', index: 0 }, index }));
  return { ...plainTextPlan(text, limits), buttons: rendered };
}

/** A plain-text plan within a channel's limits (default Slack's: chunks of 3000 units at most, three at most; the last one cut with `…`). Pure. */
export function plainTextPlan(text: string, limits: TextLimits = TEXT_LIMITS.slack, attachments: readonly RenderAttachment[] = []): RenderPlan {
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
  return { markup: 'plain', chunks, buttons: [], fallbackReplies: [], attachments: [...attachments] };
}

/** What one send is, whatever it carries. */
interface Sending {
  userId: number;
  channel: DeliveringChannel;
  key: string;
  plan: RenderPlan;
  edit: boolean;
  conversationId: string;
  messageId?: string;
  buttonsExpireAt: number;
  replyRefs?: { subject?: string };
  salon?: string;
  silent?: boolean;
}

let requestCounter = 0;

/**
 * Deliveries to a PERSON on a linked channel (lots C9.2, C9.3, C9.4: Slack and Discord direct messages — Discord's address is `user:<id>`, the connector opens
 * the direct message, or one of her own SALONS when asked (`salon`) —, Matrix's the direct ROOM the person last wrote from, re-checked by the connector before each send, its other member against her VERIFIED Matrix user id: `verifiedPeerOf`): the module resolves where (the person's code link on a running instance,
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
    /** WhatsApp's in-process window notes (lot C9.5): a message handled a moment ago in this process, not yet on the link. Absent: the link's stored time alone. */
    @Optional() private readonly windows?: WhatsAppWindows,
    /**
     * The hook behind « tell the person her link was refused » (decision of 2026-12-01): a send refused on the peer (`PEER_MISMATCH`, `PEER_UNVERIFIED`) reports its link
     * here, at most once a day per link. Absent: nothing reported. Never awaited, never able to fail the send.
     */
    @Optional() private readonly refusals?: ConversationLinkRefusals,
    /** Discord's shared poll health: a send with the token of ANOTHER application is refused. Absent: no such guard. */
    @Optional() private readonly discordFleet?: DiscordFleet,
    /** Discord: whose each salon is. Absent: nobody's (`NO_SALON`). */
    @Optional() private readonly salons?: DiscordSalons,
  ) {}

  /** Whether `salon` is a channel the app opened for this very person on this bot: a channel's address alone gives no right to write there. */
  private async isSalonOf(userId: number, channel: DeliveringChannel, instance: string, salon: string): Promise<boolean> {
    return channel === 'discord' && (await this.salons?.ownerOf(instance, salon)) === userId;
  }

  /** The code of an account the poll found to be the wrong one: nothing may leave under it (Matrix, Discord), or null. */
  private async accountRefusal(channel: DeliveringChannel, instance: string): Promise<string | null> {
    if (channel === 'matrix') return (await this.matrixFleet?.sendRefusal(instance)) ?? null;
    return channel === 'discord' ? ((await this.discordFleet?.sendRefusal(instance)) ?? null) : null;
  }

  /** Whether the person has a link on a running instance of `channel` (a channel « ready » for her). */
  async reachable(userId: number, channel: InboundChannel): Promise<boolean> {
    return (await this.addressOf(userId, channel)) !== null;
  }

  /** The person's link on a running instance (`preferred` first, else the oldest), or null. */
  async addressOf(userId: number, channel: InboundChannel, preferred?: string): Promise<{ instance: string; address: string } | null> {
    const link = await this.liveLink(userId, channel, preferred);
    return link === null ? null : { instance: link.instance, address: link.address };
  }

  /** Every address the person linked on a running instance, the oldest link first. */
  async addressesOf(userId: number, channel: InboundChannel): Promise<Array<{ instance: string; address: string }>> {
    return (await this.liveLinks(userId, channel)).map(({ instance, address }) => ({ instance, address }));
  }

  private async liveLinks(userId: number, channel: InboundChannel): Promise<ConvChannelLinkEntity[]> {
    return (await this.links.linksOf(userId, channel)).filter((link) => serves(this.instances.get(channel, link.instance), userId));
  }

  /** The link a send goes to: the instance preferred, else the oldest; an `address` given is exact (hers, or nothing). */
  private async liveLink(userId: number, channel: InboundChannel, preferred?: string, address?: string): Promise<ConvChannelLinkEntity | null> {
    const live = (await this.liveLinks(userId, channel)).filter((link) => address === undefined || link.address === address);
    return live.find((candidate) => candidate.instance === preferred) ?? live[0] ?? null;
  }

  /**
   * The Matrix user id the linked person writes from, which the connector re-checks against the other member of her direct room at every send
   * (`MatrixTarget.peer`: `PEER_MISMATCH` when it is somebody else), or null when the link cannot vouch for one (the send is then refused: `PEER_UNVERIFIED`).
   * The link stores only a KEYED hash of the sender (`sender_ref`, not reversible) and the connector's `senderLabel` — the user id itself, kept in the
   * 320-character `label` column (a Matrix id is 255 bytes at most; the connector's own label stops at 64, `MatrixFleet` restores a longer one from the poll's event) —
   * as a CANDIDATE: it is trusted only when its keyed reference (the very `refOf` the connector hashed the sender with) equals the link's `sender_ref`. A label that
   * was edited, masked, cut, absent (a link made before the label was widened, for an id past 64 characters) or made under another key is no peer.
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

  /**
   * WhatsApp's two fail-closed gates (lot C9.5), judged BEFORE any reservation or call: (1) the address the link would send to must be the phone number the
   * link's keyed `sender_ref` was made from (`ref('usr:<number id>:<wa_id>')` recomputed and compared in constant time: a row whose address was altered or
   * pointed elsewhere is `PEER_UNVERIFIED`, nothing leaves); (2) the 24-hour window must be open — the later of the link's stored last message and this process's
   * note — else `OUTSIDE_WINDOW`. Returns the refusal code, or the last message time to prime the connector's window with.
   */
  private whatsappGate(link: ConvChannelLinkEntity, now: number): { code: string } | { lastAt: number } {
    if (!this.addressVouched(link)) return { code: PEER_UNVERIFIED };
    const lastAt = Math.max(link.lastInboundAt ?? 0, this.windows?.lastInboundAt(link.instance, link.address) ?? 0);
    return windowOpen(lastAt, now) ? { lastAt } : { code: OUTSIDE_WINDOW };
  }

  /** The WhatsApp refusal as a delivery result, or null when the send may go (the connector's window is then primed with the time the gates used). */
  private whatsappPreflight(link: ConvChannelLinkEntity): DeliveryResult | null {
    const gate = this.whatsappGate(link, Date.now());
    if ('code' in gate) return { status: 'failed', failure: 'permanent', code: gate.code };
    this.windows?.note(link.instance, link.address, gate.lastAt);
    return null;
  }

  /**
   * The address the link would send to must be the person the link's keyed `sender_ref` was made from (`ref('usr:<instance>:<address>')` recomputed with the channel's
   * own raw id and compared in constant time): WhatsApp's phone number (lot C9.5), Signal's ACI (lot C9.6). A row whose address was altered or pointed elsewhere is
   * not vouched for.
   */
  private addressVouched(link: Pick<ConvChannelLinkEntity, 'instance' | 'address' | 'senderRef'>, channel: 'whatsapp' | 'signal' = 'whatsapp'): boolean {
    try {
      const raw = channel === 'signal' ? signalUserRawId(link.instance, link.address) : userRawId(link.instance, link.address);
      return sameRef(this.keys.refHasher().ref(channel, raw), link.senderRef);
    } catch {
      return false;
    }
  }

  /**
   * Signal's fail-closed gate (lot C9.6), judged BEFORE any reservation or call: the address the link would send to must be the ACI its `sender_ref` was made from
   * (`PEER_UNVERIFIED`, permanent, nothing leaves). Signal has no service window to judge (the person's own client is the recipient), and the connector refuses a send to its
   * own account itself.
   */
  private signalPreflight(link: ConvChannelLinkEntity): DeliveryResult | null {
    return this.addressVouched(link, 'signal') ? null : { status: 'failed', failure: 'permanent', code: PEER_UNVERIFIED };
  }

  /**
   * The connector's « read elsewhere » mark (`Connector.markSeen`) on messages delivered to the person through `instance`: the doors of a send (active, their own link on
   * THAT running instance, the wrong-account guard, Matrix's verified peer). Nothing reserved, nothing recorded.
   */
  async markSeen({ userId, channel, instance, refs }: ChannelSeenMark): Promise<DeliveryResult> {
    const connector = this.connectors.registry.connector(channel, instance);
    if (connector?.markSeen === undefined) return { status: 'skipped', code: 'NO_CONNECTOR' };
    if (!(await this.directory.isActive(userId))) return { status: 'skipped', code: 'INACTIVE' };
    const links = (await this.liveLinks(userId, channel)).filter((one) => one.instance === instance);
    const refused = links.length === 0 ? null : await this.accountRefusal(channel, instance);
    if (refused !== null) return { status: 'failed', failure: 'unauthorized', code: refused };
    // Two of their accounts linked to one bot: the message is in one of the two places.
    let result: DeliveryResult = { status: 'skipped', code: 'NO_LINK' };
    for (const link of links) {
      const peer = channel === 'matrix' ? this.verifiedPeerOf(link) : undefined;
      result = peer === null ? { status: 'failed', failure: 'permanent', code: PEER_UNVERIFIED } : await connector.markSeen({ target: { address: link.address, ...(peer === undefined ? {} : { peer }) } as MatrixTarget, refs });
      if (result.status === 'sent') break;
    }
    return result;
  }

  async sendText(input: ChannelTextSend): Promise<ChannelSendResult> {
    const { channel, userId, key } = input;
    const sending: Sending = {
      userId,
      channel,
      key,
      plan: plainTextPlan(input.text, TEXT_LIMITS[channel], input.attachments),
      edit: false,
      conversationId: input.conversationId ?? `ch:${key}`.slice(0, 128),
      buttonsExpireAt: Date.now() + TEXT_TTL_MS,
      ...(input.replyRefs ? { replyRefs: input.replyRefs } : {}),
      ...(input.salon === undefined ? {} : { salon: input.salon }),
      silent: input.silent,
    };
    return this.send(sending, () => this.liveLink(userId, channel, input.instance, input.address));
  }

  /**
   * A card with signed buttons to a person (or its redraw): the same doors as a text (an active account, her own code link on a running instance, the wrong-account
   * guard), its buttons bound by the module to the account, the conversation and the messages it went out as (`conv_card_handle`), its messages remembered for the replies.
   */
  async sendCard(input: ChannelCardSend): Promise<ChannelSendResult> {
    const { channel, userId, conversationId, messageId, instance } = input;
    const sending: Sending = {
      userId,
      channel,
      key: conversationId,
      plan: cardTextPlan(input.text, input.buttons, TEXT_LIMITS[channel]),
      edit: input.edit,
      conversationId,
      messageId,
      buttonsExpireAt: input.expiresAt,
      replyRefs: { subject: messageId },
      ...(input.salon === undefined ? {} : { salon: input.salon }),
    };
    return this.send(sending, async () => {
      const link = await this.liveLink(userId, channel, instance, input.address);
      return instance === undefined || link?.instance === instance ? link : null;
    });
  }

  private async send(input: Sending, linkOf: () => Promise<ConvChannelLinkEntity | null>): Promise<ChannelSendResult> {
    const { channel, userId, key, plan } = input;
    if (input.replyRefs?.subject !== undefined && !isOpaqueSubject(input.replyRefs.subject)) return this.done(channel, null, { status: 'failed', failure: 'permanent', code: 'SUBJECT_NOT_OPAQUE' });
    if (!(await this.directory.isActive(userId))) return this.done(channel, null, { status: 'skipped', code: 'INACTIVE' });
    const link = await linkOf();
    if (link === null) return this.done(channel, null, { status: 'skipped', code: 'NO_LINK' });
    if (input.salon !== undefined && !(await this.isSalonOf(userId, channel, link.instance, input.salon))) return this.done(channel, null, { status: 'skipped', code: 'NO_SALON' });
    const target = { instance: link.instance, address: link.address };
    if (plan.chunks.length === 0 && plan.attachments.length === 0) return this.done(channel, target.instance, { status: 'skipped', code: 'NOTHING_TO_SEND' });
    const refused = await this.accountRefusal(channel, target.instance);
    if (refused !== null) return this.done(channel, target.instance, { status: 'failed', failure: 'unauthorized', code: refused });
    // Matrix: fail CLOSED. No verified peer, no send (never a send without the connector's check of who the room's other member is).
    const peer = channel === 'matrix' ? this.verifiedPeerOf(link) : undefined;
    if (peer === null) return this.refusedOn(link, input, { status: 'failed', failure: 'permanent', code: PEER_UNVERIFIED });
    const gated = channel === 'whatsapp' ? this.whatsappPreflight(link) : channel === 'signal' ? this.signalPreflight(link) : null;
    if (gated !== null) return this.refusedOn(link, input, gated);
    const recipient = this.runtime.participants.idOf(userId);
    requestCounter += 1;
    const request = { requestId: requestCounter, channel, recipient, key, edit: input.edit, plan } as DeliverRequest;
    const delivery = this.deliveryOf(input, target, peer);
    try {
      const result = await withChannelDelivery({ channel, recipient, key, delivery }, () => this.connectors.registry.deliver(request));
      return this.refusedOn(link, input, result);
    } catch {
      return this.done(channel, target.instance, { status: 'failed', failure: 'transient', code: 'DELIVERY_THREW' });
    }
  }

  /**
   * Where one send goes: the link's room (and, for Matrix, the verified peer the connector re-checks) or the salon asked, the conversation, the instance. The `account` is the
   * person's wherever it goes: only she may press the buttons of a card sent to her salon.
   */
  private deliveryOf(input: Sending, target: { instance: string; address: string }, peer: string | undefined): ResolvedDelivery {
    const { conversationId, messageId } = input;
    const place: MatrixTarget = { address: input.salon ?? target.address, ...(peer === undefined ? {} : { peer }), ...(input.silent ? { silent: true } : {}) };
    return {
      target: place,
      conversationId,
      cards: { conversationId, ...(messageId === undefined ? {} : { messageId }) },
      buttonsExpireAt: input.buttonsExpireAt,
      instance: target.instance,
      userId: input.userId,
      account: input.channel === 'whatsapp' ? userRawId(target.instance, target.address) : input.channel === 'signal' ? signalUserRawId(target.instance, target.address) : target.address,
      ...(input.replyRefs ? { replyRefs: input.replyRefs } : {}),
    };
  }

  /**
   * The result of a send to `link`'s person (`done`), and, when the peer no longer matches the link (`PEER_MISMATCH`, `PEER_UNVERIFIED`), the link reported to
   * `ConversationLinkRefusals` (fire and forget: the notice is the host's, deduped per link per day, and a failing hook never changes this result).
   */
  private refusedOn(link: ConvChannelLinkEntity, input: Pick<Sending, 'userId' | 'channel'>, result: DeliveryResult): ChannelSendResult {
    if (result.status === 'failed' && isLinkRefusalCode(result.code)) void this.refusals?.report({ userId: input.userId, channel: input.channel, linkId: link.id, code: result.code }).catch(() => undefined);
    return this.done(input.channel, link.instance, result);
  }

  private done(channel: InboundChannel, instance: string | null, result: DeliveryResult): ChannelSendResult {
    traceChannel(this.log, channel, 'delivered', result.status === 'sent' ? 'ok' : channel === 'signal' && result.code === SIGNAL_CHALLENGE ? 'violation' : 'info', { status: result.status, ...(result.code === undefined ? {} : { code: result.code }), ...(instance === null ? {} : { instance }) });
    return { ...result, instance };
  }
}
