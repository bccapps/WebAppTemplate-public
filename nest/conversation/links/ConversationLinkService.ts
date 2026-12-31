/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { In, IsNull, LessThan, MoreThan, Not, type Repository } from 'typeorm';
import { isUniqueViolation } from '../../common/utils/dbErrors';
import type { LinkOutcome, LinkPolicy, PendingLink } from '../core/types';
import { ConvCardHandleEntity } from '../entities/ConvCardHandleEntity';
import { ConvDeliveryEntity } from '../entities/ConvDeliveryEntity';
import { ConvChannelLinkEntity } from '../entities/ConvChannelLinkEntity';
import { ConvLinkCodeEntity } from '../entities/ConvLinkCodeEntity';
import type { ConversationRuntimeOptions } from '../conversationOptions';
import { CONVERSATION_LOG, CONVERSATION_OPTIONS, type ConversationLog } from '../ports';
import { CONVERSATION_TELEGRAM_OPTIONS, type TelegramRuntimeOptions } from '../telegram/telegramOptions';
import { CoreLinkRules } from './CoreLinkRules';
import { LinkReplyBudget } from './LinkReplyBudget';
import { ConversationLinkListeners } from './linkListeners';

/** `outcome` of a code cancelled because it was written where others may read it. */
export const CODE_SEEN = 'seen';

/** What a link route answers when the link is not the caller's (or does not exist): the same code for both. */
export class ConversationLinkError extends Error {
  constructor(readonly code: 'NOT_FOUND') {
    super(code);
    this.name = 'ConversationLinkError';
  }
}

export interface IssuedCode {
  /** The code, shown ONCE: only its SHA-256 is stored. */
  code: string;
  expiresAt: number;
  /** The row id (`linkId` of the core): a correlation id for traces, never the code. */
  linkId: string;
}

export interface RedeemInput {
  channel: string;
  /** The connector instance that received the code (the bot): a code only works on the instance it was made for. */
  instance: string;
  code: string;
  /** Keyed reference of the sender on the channel (`InboundEvent.sender.ref`). */
  senderRef: string;
  /** Where the sender wrote from (a private chat id). Personal data. */
  address: string;
  /** `@handle`, for the linking screen. Personal data. */
  label?: string;
  lang?: string;
}

const hashOf = (code: string): string => createHash('sha256').update(code, 'utf8').digest('hex');

/**
 * Account links by one-time code. The user asks for a code for ONE bot (`issueCode`: 32 random bytes shown once, SHA-256 stored, short lived,
 * the oldest pending codes drop at the cap), sends `/start <code>` to THAT bot from her Telegram account, and the poll hands it to `redeem`:
 * a conditional `UPDATE … WHERE used_at IS NULL` consumes the code (two deliveries cannot both win), then the core's `util linkRedeem` says what
 * to do (`unknown`, `expired`, `conflict`, `alreadyLinked`, `limit`, `linked`: the host only supplies the facts), the row is written, and the two
 * facts the core reasoned on are checked AGAIN after the write (« record, then count »): two users racing for one account both lose, and
 * parallel links never leave more than `maxLinks`. The sender is stored as a KEYED reference; the chat id (`address`) is the one clear datum.
 * Nothing here traces a code, a reference, an address or a handle.
 *
 * An attempt that opened NO code (`unknown`: a stranger sending `/start <anything>`) is answered within a budget (`LinkReplyBudget`: per bot, per sender, per
 * chat); past it the attempt is consumed all the same and the listeners are told `throttled: true`, so the app does not answer. An attempt that carried a
 * real code (whatever its outcome) is the code owner's and is never throttled: only someone who holds the secret reaches those outcomes.
 */
@Injectable()
export class ConversationLinkService {
  private readonly replyBudget: LinkReplyBudget;

  constructor(
    @InjectRepository(ConvChannelLinkEntity) private readonly links: Repository<ConvChannelLinkEntity>,
    @InjectRepository(ConvLinkCodeEntity) private readonly codes: Repository<ConvLinkCodeEntity>,
    @InjectRepository(ConvCardHandleEntity) private readonly handles: Repository<ConvCardHandleEntity>,
    private readonly rules: CoreLinkRules,
    private readonly listeners: ConversationLinkListeners,
    @Inject(CONVERSATION_TELEGRAM_OPTIONS) private readonly options: TelegramRuntimeOptions,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
    // The account <-> participant id rule of the module (`participants` option): the same one the tickets use.
    @Inject(CONVERSATION_OPTIONS) private readonly runtime: Pick<ConversationRuntimeOptions, 'participants'>,
  ) {
    this.replyBudget = new LinkReplyBudget({ perBotPerHour: options.startRepliesPerBotPerHour, perSenderPerHour: options.startRepliesPerSenderPerHour, chatSpacingMs: options.startReplySpacingMs });
  }

  private policy(): LinkPolicy {
    return { codeTtlMs: this.options.linkCodeTtlMs, maxPending: this.options.maxPendingCodes, maxLinks: this.options.maxLinks };
  }

  /** A new code for `userId` on `(channel, instance)`. The core fixes its expiry and says which older pending codes fall. */
  async issueCode(userId: number, channel: string, instance: string, now: number = Date.now()): Promise<IssuedCode> {
    await this.codes.delete({ expiresAt: LessThan(now) });
    const participantId = this.runtime.participants.idOf(userId);
    const open = await this.codes.find({ where: { userId, channel, instance, usedAt: IsNull(), expiresAt: MoreThan(now) } });
    const pending: PendingLink[] = open.map((row) => ({ linkId: row.id, channel, participantId, createdAt: row.createdAt, expiresAt: row.expiresAt }));
    const { link, dropped } = this.rules.issue({ policy: this.policy(), now, channel, participantId, linkId: randomUUID(), pending });
    const code = randomBytes(32).toString('base64url');
    await this.codes.insert({ id: link.linkId, channel, instance, userId, codeHash: hashOf(code), createdAt: link.createdAt, expiresAt: link.expiresAt, usedAt: null, outcome: null });
    if (dropped.length > 0) await this.codes.delete({ id: In(dropped), usedAt: IsNull() });
    this.log.trace('conversation.link', 'info', { code: 'ISSUED', instance, linkId: link.linkId, dropped: dropped.length });
    return { code, expiresAt: link.expiresAt, linkId: link.linkId };
  }

  /** A code presented by `senderRef` to `instance`: consumes it (once) and links the sender, or says why not. Never throws for a bad code. */
  async redeem(input: RedeemInput, now: number = Date.now()): Promise<LinkOutcome> {
    const row = await this.codes.findOne({ where: { codeHash: hashOf(input.code) } });
    const usable = row !== null && row.usedAt === null && row.channel === input.channel && row.instance === input.instance;
    if (!usable) return this.finish(input, this.noCode(input, now), undefined, undefined, now);
    const claimed = await this.codes.update({ id: row.id, usedAt: IsNull() }, { usedAt: now });
    if ((claimed.affected ?? 0) !== 1) return this.finish(input, this.noCode(input, now), undefined, undefined, now);
    const outcome = await this.decide(input, row, now);
    await this.codes.update({ id: row.id }, { outcome });
    return this.finish(input, outcome, row.userId, row.id, now);
  }

  /**
   * Codes of this bot were seen where others may read them: spent on the spot, linking nobody (whoever read one could link THEIR account with it). True when one was still good.
   */
  async cancelCodes({ channel, instance, codes }: Pick<RedeemInput, 'channel' | 'instance'> & { codes: readonly string[] }, now: number = Date.now()): Promise<boolean> {
    if (codes.length === 0) return false;
    const spent = await this.codes.update({ codeHash: In(codes.map(hashOf)), channel, instance, usedAt: IsNull() }, { usedAt: now, outcome: CODE_SEEN });
    return (spent.affected ?? 0) > 0;
  }

  /** No usable code (unknown, already used, made for another bot, or lost the race): the core's own answer for « no pending link ». */
  private noCode(input: RedeemInput, now: number): LinkOutcome {
    return this.rules.redeem({ policy: this.policy(), now, channel: input.channel, ref: input.senderRef, linkCount: 0 }).outcome;
  }

  private async decide(input: RedeemInput, row: ConvLinkCodeEntity, now: number): Promise<LinkOutcome> {
    const { channel, instance, senderRef } = input;
    const known = await this.links.find({ where: { channel, senderRef } });
    const other = known.find((link) => link.userId !== row.userId);
    const here = known.some((link) => link.instance === instance);
    const { idOf } = this.runtime.participants;
    const owner = other ? idOf(other.userId) : here ? idOf(row.userId) : undefined;
    const linkCount = await this.links.count({ where: { userId: row.userId, channel, instance } });
    const pending: PendingLink = { linkId: row.id, channel, participantId: idOf(row.userId), createdAt: row.createdAt, expiresAt: row.expiresAt };
    const { outcome } = this.rules.redeem({ policy: this.policy(), now, channel, ref: senderRef, pending, ...(owner === undefined ? {} : { owner }), linkCount });
    if (outcome !== 'linked') return outcome;
    return this.write(input, row, now);
  }

  /** Writes the link, then re-checks what the core judged before the write: a concurrent link of the same account, or one too many. */
  private async write(input: RedeemInput, row: ConvLinkCodeEntity, now: number): Promise<LinkOutcome> {
    const { channel, instance, senderRef } = input;
    const id = randomUUID();
    try {
      await this.links.insert({ id, channel, instance, userId: row.userId, senderRef, address: input.address, label: input.label ?? null, source: 'code', createdAt: now });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const mine = await this.links.findOne({ where: { channel, instance, senderRef } });
      return mine !== null && mine.userId === row.userId ? 'alreadyLinked' : 'conflict';
    }
    const after = await this.links.find({ where: { channel, senderRef } });
    const conflict = after.some((link) => link.userId !== row.userId);
    const over = (await this.links.count({ where: { userId: row.userId, channel, instance } })) > this.policy().maxLinks;
    if (!conflict && !over) return 'linked';
    await this.links.delete({ id });
    return conflict ? 'conflict' : 'limit';
  }

  private async finish(input: RedeemInput, outcome: LinkOutcome, userId: number | undefined, linkId: string | undefined, now: number): Promise<LinkOutcome> {
    const throttled = userId === undefined && !this.replyBudget.allow({ instance: input.instance, senderRef: input.senderRef, chat: input.address }, now);
    this.log.trace('conversation.link', outcome === 'linked' ? 'ok' : 'info', { code: outcome.replace(/([A-Z])/g, '_$1').toUpperCase(), instance: input.instance, throttled, ...(linkId === undefined ? {} : { linkId }) });
    const failed = await this.listeners.emit('onLinkAttempt', {
      channel: input.channel,
      instance: input.instance,
      outcome,
      ...(userId === undefined ? {} : { userId }),
      address: input.address,
      throttled,
      ...(input.lang === undefined ? {} : { lang: input.lang }),
    });
    if (failed > 0) this.log.trace('conversation.link', 'info', { code: 'LISTENER_FAILED', instance: input.instance, failed });
    return outcome;
  }

  /** The links of a user, oldest first, optionally on one channel. */
  async linksOf(userId: number, channel?: string): Promise<ConvChannelLinkEntity[]> {
    return this.links.find({ where: { userId, ...(channel === undefined ? {} : { channel }) }, order: { createdAt: 'ASC', id: 'ASC' } });
  }

  /** The link of a sender on one instance (who is this account?), or null. */
  async linkOfSender(channel: string, instance: string, senderRef: string): Promise<ConvChannelLinkEntity | null> {
    return this.links.findOne({ where: { channel, instance, senderRef } });
  }

  /**
   * Lot C9.4 (Matrix): points a link at the room its owner last wrote from — ONE conditional statement on the link's id (a link removed meanwhile matches
   * nothing). True when the address changed. The caller has identified the link by the sender's own keyed reference and bounded the address.
   */
  async moveAddress(linkId: string, address: string): Promise<boolean> {
    const done = await this.links.update({ id: linkId, address: Not(address) }, { address });
    return (done.affected ?? 0) === 1;
  }

  /**
   * Lot C9.5 (WhatsApp): records that the linked sender wrote at `at` (host ms) — her 24-hour window opens or is renewed. Two conditional statements on the
   * sender's keyed reference (no read: nothing matches for a stranger), the stored time only ever moves forward.
   * Returns whether a link of the sender took the time (false: no such link, or one already at or past `at`). Never throws for a missing link.
   */
  async touchInbound(channel: string, instance: string, senderRef: string, at: number): Promise<boolean> {
    const first = await this.links.update({ channel, instance, senderRef, lastInboundAt: IsNull() }, { lastInboundAt: at });
    const later = await this.links.update({ channel, instance, senderRef, lastInboundAt: LessThan(at) }, { lastInboundAt: at });
    return (first.affected ?? 0) + (later.affected ?? 0) > 0;
  }

  /**
   * Removes one link of the user; another user's link, an unknown id and a malformed one are the same `NOT_FOUND`. ONE transaction: the signed buttons
   * already sent to that account are revoked FIRST (`conv_card_handle`, keyed by the account's reference = the link's `sender_ref`: unlinking takes back
   * the right to answer), the person's delivery rows on that instance go with the link (`conv_delivery`: nothing of a delivery outlives the link it served),
   * then the link is deleted. A failing revocation rolls everything back and throws: the link is still there, so the user retries,
   * and no card is left pressable by an account that is no longer linked. With `channel`, a link of another channel is the same `NOT_FOUND`.
   */
  async unlink(userId: number, linkId: string, channel?: string): Promise<void> {
    const row = await this.links.findOne({ where: { id: linkId, userId, ...(channel === undefined ? {} : { channel }) } });
    if (row === null) throw new ConversationLinkError('NOT_FOUND');
    const deleted = await this.links.manager.transaction(async (tx) => {
      await tx.delete(ConvCardHandleEntity, { channel: row.channel, instance: row.instance, accountRef: row.senderRef });
      await tx.delete(ConvDeliveryEntity, { channel: row.channel, instance: row.instance, userId });
      return (await tx.delete(ConvChannelLinkEntity, { id: row.id, userId })).affected ?? 0;
    });
    if (deleted !== 1) throw new ConversationLinkError('NOT_FOUND');
    this.log.trace('conversation.link', 'info', { code: 'UNLINKED', instance: row.instance });
    await this.listeners.emit('onUnlinked', { channel: row.channel, instance: row.instance, userId });
  }

  /** The users with a link on one instance (each once, by id). */
  async userIdsOfInstance(channel: string, instance: string): Promise<number[]> {
    const rows = await this.links.find({ where: { channel, instance }, select: { userId: true }, order: { userId: 'ASC' } });
    return [...new Set(rows.map((row) => row.userId))];
  }

  /** A bot is gone (revoked, replaced): its links, codes, cards and delivery rows go with it. Returns the counts and the users whose links went (to tell them). */
  async removeInstance(channel: string, instance: string): Promise<{ links: number; codes: number; userIds: number[] }> {
    const userIds = await this.userIdsOfInstance(channel, instance);
    const links = await this.links.delete({ channel, instance });
    const codes = await this.codes.delete({ channel, instance });
    await this.handles.delete({ channel, instance });
    await this.links.manager.delete(ConvDeliveryEntity, { channel, instance });
    return { links: links.affected ?? 0, codes: codes.affected ?? 0, userIds };
  }

  /** Deletes the link codes whose life is over (`expires_at` before `now`): used or not, a code has no use after its expiry. Returns the count. */
  async purgeCodes(now: number): Promise<number> {
    return (await this.codes.delete({ expiresAt: LessThan(now) })).affected ?? 0;
  }

  /** Erases every link and code of a user (account deletion). */
  async forgetUser(userId: number): Promise<void> {
    await this.links.delete({ userId });
    await this.codes.delete({ userId });
  }
}
