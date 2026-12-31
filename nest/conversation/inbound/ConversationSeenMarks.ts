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
import { MoreThanOrEqual, type Repository } from 'typeorm';
import type { DeliveryResult } from '../core/connectors/core/cjs';
import { ConvDeliveryEntity } from '../entities/ConvDeliveryEntity';
import { parseRefs } from '../host/ConversationDeliveryHost';
import { ConversationConnectors } from '../host/ConversationConnectors';
import { ConversationTelegramTargets } from '../links/ConversationTelegramTargets';
import { CONVERSATION_DIRECTORY, CONVERSATION_LOG, type ConversationDirectory, type ConversationLog } from '../ports';
import { TELEGRAM_CHANNEL } from '../telegram/telegramConstants';
import { ConversationChannelDeliveries, isDeliveringChannel } from './ConversationChannelDeliveries';

/** The most deliveries one call looks through, and the most it marks on one channel account (the newest): a long absence never becomes a burst of calls. */
export const SEEN_LOOKED_MAX = 500;
export const SEEN_MARKED_MAX = 20;
/** A message that no longer exists there: the next ones are still marked. */
const GONE = 'MESSAGE_GONE';

export interface SeenMarkInput {
  userId: number;
  /** Which of the person's deliveries carried what they read, by delivery key (the app chose the keys). */
  includes: (deliveryKey: string) => boolean;
  /** Host ms: deliveries made before are not looked at. */
  since: number;
  /** Channels to leave alone: the one they read it on, those they (or an administrator) switched off. */
  except?: readonly string[];
}

/** The person's deliveries on one account of a channel, the newest first. */
type Account = { channel: string; instance: string; rows: ConvDeliveryEntity[] };

/**
 * « Read elsewhere »: what a person read on one channel is marked on the others where the hub sent it to them — the bot's reaction on its OWN message
 * (`Connector.markSeen`), never an edit nor a deletion: the conversation stays whole everywhere. The same doors as a delivery: an active account, their own link on a running
 * instance, the wrong-account guard, Matrix's verified peer. Best effort: a channel that has no such mark (e-mail, WhatsApp, Signal) or keeps no id is passed over; a refusal
 * stops that account's marks only. Never throws. Trace `conversation.seen` (channel, instance, how many, a code).
 */
@Injectable()
export class ConversationSeenMarks {
  constructor(
    @InjectRepository(ConvDeliveryEntity) private readonly rows: Repository<ConvDeliveryEntity>,
    private readonly connectors: ConversationConnectors,
    private readonly telegram: ConversationTelegramTargets,
    private readonly deliveries: ConversationChannelDeliveries,
    @Inject(CONVERSATION_DIRECTORY) private readonly directory: ConversationDirectory,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
  ) {}

  /** Marks them; how many messages were marked. */
  async mark(input: SeenMarkInput): Promise<number> {
    try {
      if (!(await this.directory.isActive(input.userId))) return 0;
      const accounts = await this.accountsOf(input);
      const marked = await Promise.all(accounts.map((account) => this.markAccount(input.userId, account)));
      return marked.reduce((sum, count) => sum + count, 0);
    } catch {
      this.log.trace('conversation.seen', 'info', { code: 'SEEN_FAILED' });
      return 0;
    }
  }

  private async accountsOf({ userId, includes, since, except }: SeenMarkInput): Promise<Account[]> {
    const rows = await this.rows.find({ where: { userId, state: 'delivered', createdAt: MoreThanOrEqual(since) }, order: { createdAt: 'DESC' }, take: SEEN_LOOKED_MAX });
    const accounts = new Map<string, Account>();
    for (const row of rows) {
      const { channel, instance } = row;
      if (except?.includes(channel) || !includes(row.deliveryKey) || !this.canMark(channel, instance)) continue;
      const account = accounts.get(`${channel}|${instance}`) ?? { channel, instance, rows: [] };
      if (account.rows.length < SEEN_MARKED_MAX) account.rows.push(row);
      accounts.set(`${channel}|${instance}`, account);
    }
    return [...accounts.values()];
  }

  private canMark(channel: string, instance: string): boolean {
    return this.connectors.registry.connector(channel, instance)?.markSeen !== undefined;
  }

  private async markAccount(userId: number, { channel, instance, rows }: Account): Promise<number> {
    let marked = 0;
    let code: string | undefined;
    // A text cut in several messages gets one mark, under its end. Matrix reads its room again before each call (is it still theirs?): all in one.
    const refs = rows.flatMap((row) => parseRefs(row.sentRefs).slice(-1));
    const batches = channel === 'matrix' && refs.length > 0 ? [refs] : refs.map((ref) => [ref]);
    for (const batch of batches) {
      const result = await this.markBatch(userId, channel, instance, batch);
      if (result.status === 'sent') marked += batch.length;
      else code = result.code ?? result.status;
      if (result.status !== 'sent' && result.code !== GONE) break;
    }
    this.log.trace('conversation.seen', marked > 0 ? 'ok' : 'info', { channel, instance, marked, ...(code === undefined ? {} : { code }) });
    return marked;
  }

  private async markBatch(userId: number, channel: string, instance: string, refs: string[]): Promise<DeliveryResult> {
    if (channel === TELEGRAM_CHANNEL) return this.markTelegram(userId, instance, refs);
    return isDeliveringChannel(channel) ? this.deliveries.markSeen({ userId, channel, instance, refs }) : { status: 'skipped', code: 'NO_CONNECTOR' };
  }

  /** A message id says nothing of its chat: with two accounts linked to one bot, the message is in one of the two. */
  private async markTelegram(userId: number, instance: string, refs: string[]): Promise<DeliveryResult> {
    let result: DeliveryResult = { status: 'skipped', code: 'NO_LINK' };
    for (const { address } of (await this.telegram.addressesOf(userId)).filter((one) => one.instance === instance)) {
      result = (await this.connectors.registry.connector(TELEGRAM_CHANNEL, instance)?.markSeen?.({ target: { address }, refs })) ?? result;
      if (result.status === 'sent') break;
    }
    return result;
  }
}
