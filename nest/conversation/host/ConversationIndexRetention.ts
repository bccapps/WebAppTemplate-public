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
import { In, type Repository, type SelectQueryBuilder } from 'typeorm';
import { VccConversationSnapshotEntity, VccTicketEntity, type Ticket } from '../core/kits/nest';
import type { ConversationRuntimeOptions } from '../conversationOptions';
import { ConvConversationAccountEntity } from '../entities/ConvConversationAccountEntity';
import { ConvConversationEntity } from '../entities/ConvConversationEntity';
import { CONVERSATION_OPTIONS } from '../ports';

/** `c.retain_until` and `c.created_at` are the raw columns: the expression also sits inside a sub-query, which does not know the outer alias properties. */
const HARD_EXPIRED = '((c.retain_until IS NOT NULL AND c.retain_until < :now) OR c.created_at < :capCutoff)';

/** The cutoffs of one purge run (host ms). */
export interface IndexCutoffs {
  now: number;
  /** Closed tickets older than this are retired (`conversation_ticketRetentionDays`). */
  ticketCutoff: number;
  /** A conversation with no ticket and no save of its snapshot since this is idle (`conversation_idleRetentionDays`). */
  idleCutoff: number;
  /** A conversation with no ticket registered before this is past its hard cap, whatever its activity (`conversation_maxRetentionDays`). */
  capCutoff: number;
}

/** Page size and page cap of the idle purge (shared with the ticket purge). */
export interface IndexLimits {
  batch: number;
  maxBatches: number;
}

/**
 * The retention of the module's index (`conv_conversation`, `conv_conversation_account`) and what hangs on it. Three rules, all conditional
 * statements (a conversation written or reopened meanwhile is left alone):
 *  - `dropIndex`: the index rows of a conversation the purge deleted, only while no snapshot exists for it (a reopen between the two steps keeps them);
 *  - `purgeIdle`: a REGISTERED conversation with NO ticket is deleted (snapshot, then its index rows) once it is past a HARD date — its own
 *    `retain_until`, or the cap `conversation_maxRetentionDays` after its registration, whichever comes first, however active it is — or, with no
 *    hard date passed, once it was registered and its snapshot saved for the last time before `idleCutoff`. Never under a live lease; never while
 *    awake (`wake_at`) unless a hard date has passed. Without the kit's ticket table (the app's own ticket store) the "no ticket" test is impossible: skipped;
 *  - `purgeOrphanTickets`: a ticket of any status whose conversation has neither a snapshot nor an index row (a write that landed after an erasure)
 *    can never be answered: deleted once it expired more than `expiredBefore` ago (a ticket carries no creation date: its expiry is its only clock).
 * `countUnindexed` reports the snapshots no registration covers (an app that opened a conversation without `ConversationRegistry`);
 * `countUnregisteredRecipients` the open-ticket recipients that are accounts but not registered for their conversation (an app that asked a question
 * without `ConversationRegistry.ask`): the erasure cannot find them.
 */
@Injectable()
export class ConversationIndexRetention {
  constructor(
    @InjectRepository(ConvConversationEntity) private readonly conversations: Repository<ConvConversationEntity>,
    @InjectRepository(ConvConversationAccountEntity) private readonly accounts: Repository<ConvConversationAccountEntity>,
    @InjectRepository(VccConversationSnapshotEntity) private readonly snapshots: Repository<VccConversationSnapshotEntity>,
    // Absent when the app has its own ticket store.
    @Optional() @InjectRepository(VccTicketEntity) private readonly tickets: Repository<VccTicketEntity> | null | undefined,
    @Inject(CONVERSATION_OPTIONS) private readonly options: ConversationRuntimeOptions,
  ) {}

  /**
   * Removes the index rows of a conversation, in ONE transaction and only while it has no snapshot: a conversation reopened since the purge deleted
   * its snapshot keeps its rows (the index row first, then the links, each unless a snapshot exists or the index row came back).
   */
  async dropIndex(conversationId: string): Promise<void> {
    const noSnapshot = (table: string): string => `NOT EXISTS (${this.snapshotOf('s').where(`s.conversationId = ${table}.conversation_id`).getQuery()})`;
    await this.conversations.manager.transaction(async (manager) => {
      await manager.createQueryBuilder().delete().from(ConvConversationEntity).where(`conversation_id = :conversationId AND ${noSnapshot('conv_conversation')}`).setParameters({ conversationId }).execute();
      const noIndex = `NOT EXISTS (${this.conversations.manager.createQueryBuilder().select('1').from(ConvConversationEntity, 'i').where('i.conversationId = conv_conversation_account.conversation_id').getQuery()})`;
      await manager.createQueryBuilder().delete().from(ConvConversationAccountEntity).where(`conversation_id = :conversationId AND ${noSnapshot('conv_conversation_account')} AND ${noIndex}`).setParameters({ conversationId }).execute();
    });
  }

  /** Purges idle conversations with no ticket, page by page in `conversation_id` order. Returns how many were deleted. */
  async purgeIdle(cut: IndexCutoffs, limits: IndexLimits): Promise<number> {
    if (!this.tickets) return 0;
    let deleted = 0;
    let after = '';
    for (let page = 0; page < limits.maxBatches; page += 1) {
      const candidates = await this.idleCandidates(after, cut, limits.batch);
      for (const conversationId of candidates) deleted += (await this.purgeOne(this.tickets, conversationId, cut)) ? 1 : 0;
      if (candidates.length < limits.batch) break;
      after = candidates[candidates.length - 1];
    }
    return deleted;
  }

  /**
   * Tickets (any status) whose conversation has neither a snapshot nor an index row and that expired before `expiredBefore`: what an in-flight write
   * leaves when it lands after an erasure or a purge. Nothing can answer them, and their body holds a person's content.
   */
  async purgeOrphanTickets(expiredBefore: number): Promise<number> {
    if (!this.tickets) return 0;
    const noSnapshot = `NOT EXISTS (${this.snapshotOf('s').where('s.conversationId = vcc_ticket.conversation_id').getQuery()})`;
    const noIndex = `NOT EXISTS (${this.indexOf('i').where('i.conversationId = vcc_ticket.conversation_id').getQuery()})`;
    const result = await this.tickets.createQueryBuilder().delete().where(`expires_at < :expiredBefore AND ${noSnapshot} AND ${noIndex}`).setParameters({ expiredBefore }).execute();
    return result.affected ?? 0;
  }

  /** Snapshots no registration covers. */
  countUnindexed(): Promise<number> {
    return this.snapshots
      .createQueryBuilder('s')
      .where(`NOT EXISTS (${this.conversations.manager.createQueryBuilder().select('1').from(ConvConversationEntity, 'c').where('c.conversationId = s.conversation_id').getQuery()})`)
      .getCount();
  }

  /**
   * `SELECT 1 FROM vcc_conversation_snapshot <alias>` as a sub-query (the table gets its schema). Its own alias may use property paths; a
   * reference to the OUTER statement is written with the raw column name (`c.conversation_id`): the sub-query does not know the outer aliases.
   */
  private snapshotOf(alias: string): SelectQueryBuilder<VccConversationSnapshotEntity> {
    return this.snapshots.manager.createQueryBuilder().select('1').from(VccConversationSnapshotEntity, alias);
  }

  /** `SELECT 1 FROM conv_conversation <alias>` as a sub-query (same rules as `snapshotOf`). */
  private indexOf(alias: string): SelectQueryBuilder<ConvConversationEntity> {
    return this.conversations.manager.createQueryBuilder().select('1').from(ConvConversationEntity, alias);
  }

  private idleCandidates(after: string, cut: IndexCutoffs, batch: number): Promise<string[]> {
    return this.conversations
      .createQueryBuilder('c')
      .select('c.conversationId', 'conversationId')
      .where('c.conversationId > :after', { after })
      .andWhere(`NOT EXISTS (${this.conversations.manager.createQueryBuilder().select('1').from(VccTicketEntity, 't').where('t.conversationId = c.conversation_id').getQuery()})`)
      .andWhere(`NOT EXISTS (${this.snapshotOf('b').where(`b.conversationId = c.conversation_id AND (b.leaseUntil >= :now OR (b.wakeAt IS NOT NULL AND NOT ${HARD_EXPIRED}))`).getQuery()})`)
      .andWhere(
        `(${HARD_EXPIRED} OR (c.retainUntil IS NULL AND c.createdAt < :idleCutoff AND NOT EXISTS (${this.snapshotOf('f').where('f.conversationId = c.conversation_id AND f.updatedAt >= :idleCutoff').getQuery()})))`,
      )
      .setParameters({ now: cut.now, idleCutoff: cut.idleCutoff, capCutoff: cut.capCutoff })
      .orderBy('c.conversationId', 'ASC')
      .limit(batch)
      .getRawMany<{ conversationId: string }>()
      .then((rows) => rows.map((row) => row.conversationId));
  }

  /**
   * One idle conversation: no ticket appeared meanwhile, its snapshot (when there is one) deleted idle, then its index rows. A conversation past a
   * hard date may be awake (`wake_at`); none is ever deleted under a live lease.
   */
  private async purgeOne(tickets: Repository<VccTicketEntity>, conversationId: string, cut: IndexCutoffs): Promise<boolean> {
    if ((await tickets.countBy({ conversationId })) > 0) return false;
    const header = await this.snapshots.findOne({ where: { conversationId } });
    if (header !== null) {
      const entry = await this.conversations.findOneBy({ conversationId });
      const hard = entry !== null && ((entry.retainUntil !== null && entry.retainUntil < cut.now) || entry.createdAt < cut.capCutoff);
      const awake = hard ? '' : 'wake_at IS NULL AND ';
      const result = await this.snapshots
        .createQueryBuilder()
        .delete()
        .where(`conversation_id = :id AND revision = :revision AND ${awake}(lease_until IS NULL OR lease_until < :now)`, { id: conversationId, revision: header.revision, now: cut.now })
        .execute();
      if (result.affected !== 1) return false;
    }
    await this.dropIndex(conversationId);
    return true;
  }

  /**
   * Open-ticket recipients that are accounts (by the participant rule) but have no `conv_conversation_account` row for their conversation: a
   * ticket asked without `ConversationRegistry.ask`, which the erasure of the account cannot find. Reads the open tickets page by page (at most
   * `limits.maxBatches` pages) and returns how many recipients are unregistered.
   */
  async countUnregisteredRecipients(limits: IndexLimits): Promise<number> {
    const tickets = this.tickets;
    if (!tickets) return 0;
    let missing = 0;
    let after: { conversationId: string; id: string } | null = null;
    for (let page = 0; page < limits.maxBatches; page += 1) {
      const rows = await this.openTicketsAfter(tickets, after, limits.batch);
      missing += await this.unregisteredIn(rows);
      if (rows.length < limits.batch) break;
      const last = rows[rows.length - 1];
      after = { conversationId: last.conversationId, id: last.id };
    }
    return missing;
  }

  private openTicketsAfter(tickets: Repository<VccTicketEntity>, after: { conversationId: string; id: string } | null, batch: number): Promise<VccTicketEntity[]> {
    const query = tickets.createQueryBuilder('t').where('t.status = :open', { open: 'open' });
    if (after !== null) query.andWhere('(t.conversationId > :c OR (t.conversationId = :c AND t.id > :i))', { c: after.conversationId, i: after.id });
    return query.orderBy('t.conversationId', 'ASC').addOrderBy('t.id', 'ASC').limit(batch).getMany();
  }

  /** The recipients of these tickets that name an account with no link to the ticket's conversation. */
  private async unregisteredIn(rows: VccTicketEntity[]): Promise<number> {
    const wanted = rows.flatMap((row) => recipientAccounts(row, this.options).map((userId) => ({ conversationId: row.conversationId, userId })));
    if (wanted.length === 0) return 0;
    const linked = await this.accounts.find({ where: { conversationId: In([...new Set(wanted.map((pair) => pair.conversationId))]) } });
    const known = new Set(linked.map((link) => `${link.conversationId}\u0000${link.userId}`));
    return wanted.filter((pair) => !known.has(`${pair.conversationId}\u0000${pair.userId}`)).length;
  }
}

/** The accounts a ticket row names as recipients (participant ids that map to no account are skipped; a body that does not parse names none). */
function recipientAccounts(row: VccTicketEntity, options: ConversationRuntimeOptions): number[] {
  try {
    const ticket = JSON.parse(row.body) as Ticket;
    if (!Array.isArray(ticket.recipients)) return [];
    return ticket.recipients.flatMap((participantId) => {
      const userId = typeof participantId === 'string' ? options.participants.userOf(participantId) : null;
      return userId === null ? [] : [userId];
    });
  } catch {
    return [];
  }
}
