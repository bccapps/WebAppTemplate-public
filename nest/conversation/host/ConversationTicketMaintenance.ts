/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, type Repository } from 'typeorm';
import { CronLockService } from '../../common/services/CronLockService';
import { InstanceRoleService } from '../../common/services/InstanceRoleService';
import { VccConversationSnapshotEntity, VccTicketEntity } from '../core/kits/nest';
import { ConversationConfig } from '../ConversationConfig';
import type { ConversationRuntimeOptions } from '../conversationOptions';
import { ConvCardHandleEntity } from '../entities/ConvCardHandleEntity';
import { ConvDeliveryEntity } from '../entities/ConvDeliveryEntity';
import { ConversationLinkMaintenance } from '../links/ConversationLinkMaintenance';
import { ConversationAlarms } from './ConversationAlarms';
import { ConversationIndexRetention } from './ConversationIndexRetention';
import { CONVERSATION_LOG, CONVERSATION_OPTIONS, type ConversationLog } from '../ports';

const DAY_MS = 86_400_000;
/** Candidate conversations read per page, and pages per run: 10 000 conversations a day at most (the rest waits for the next run, in id order). */
const BATCH = 200;
const MAX_BATCHES = 50;

/** Page size and page cap of one purge run (tests lower them; the defaults are the production values). */
export interface PurgeLimits {
  batch: number;
  maxBatches: number;
}

/** What `forget` did: `forgotten` conversations deleted; `open` kept because something in them is still live (retry after cancelling). */
export interface ForgetCounts {
  forgotten: number;
  tickets: number;
  open: number;
}

/** A conversation id `forget` accepts (the registry's bound). */
const FORGET_ID_MAX = 256;

export interface PurgeCounts {
  /** Conversations whose snapshot and tickets were deleted. */
  conversations: number;
  /** Ticket rows deleted (those of the conversations above, and closed orphans). */
  tickets: number;
  /** Delivery rows deleted. */
  deliveries: number;
  /** Card handles deleted. */
  handles: number;
  /** Sent-message references past their retention deleted (the link tables' retention: 0 when the module runs without them). */
  messageRefs: number;
  /** Expired link codes deleted. */
  linkCodes: number;
  /** Registered conversations with no ticket deleted (hard date passed, or idle). */
  idle: number;
  /** Tickets with neither a snapshot nor an index row, expired for more than one lease period, deleted. */
  orphanTickets: number;
  /** Snapshots no registration covers (an app opened a conversation without `ConversationRegistry`): reported, never deleted. */
  unindexed: number;
  /** Open-ticket recipients that are accounts but not registered for their conversation (an app asked without `ConversationRegistry.ask`): reported. */
  unregisteredRecipients: number;
}

/**
 * The retention of the module (the kit purges nothing: rows only grow). Daily, on a worker, once for the whole fleet (`runIfDue`):
 *  - CLOSED conversations: a conversation is closed when every one of its tickets is closed (not `open`), its outcome is not being dispatched
 *    (`dispatch_state` not `pending`) and its expiry is older than `conversation_ticketRetentionDays`; its snapshot is then deleted — by ONE
 *    conditional statement on the revision, with no wake due and no live lease, so a conversation written meanwhile is left alone — and
 *    only when that statement took effect, its tickets with it (each by a conditional statement again). A conversation with no ticket at all
 *    (a message conversation) is retired by `ConversationIndexRetention` (hard date or idle time of its registration). The index rows of a
 *    deleted conversation go with it.
 *  - delivery rows (`delivered`, or `reserved` with a lapsed lease) and card handles older than `conversation_deliveryRetentionDays`.
 *  - through `ConversationIndexRetention`: registered conversations with no ticket past their hard date or the cap `conversation_maxRetentionDays`, or idle;
 *    tickets whose conversation has neither a snapshot nor an index row; and the alarms (unindexed snapshots, open-ticket recipients not registered)
 *    that are logged, traced and raised on the health state.
 *
 * The candidates are read page by page in `conversation_id` order, by a cursor, and a page holds ONLY conversations that can be purged now (no
 * live ticket, no awake or leased snapshot): a conversation that stays blocked never fills a page, so it cannot stall the purge. A run loops
 * until a page comes back short, and stops after `MAX_BATCHES` pages (the backlog resumes at the next run).
 */
@Injectable()
export class ConversationTicketMaintenance implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('ConversationMaintenance');
  private timer: NodeJS.Timeout | null = null;

  constructor(
    // Absent when the app has its own ticket store (the module then registers no `vcc_ticket`): its retention is the store's business.
    @Optional() @InjectRepository(VccTicketEntity) private readonly tickets: Repository<VccTicketEntity> | null | undefined,
    @InjectRepository(VccConversationSnapshotEntity) private readonly snapshots: Repository<VccConversationSnapshotEntity>,
    @InjectRepository(ConvDeliveryEntity) private readonly deliveries: Repository<ConvDeliveryEntity>,
    @InjectRepository(ConvCardHandleEntity) private readonly handles: Repository<ConvCardHandleEntity>,
    private readonly index: ConversationIndexRetention,
    private readonly config: ConversationConfig,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
    @Inject(CONVERSATION_OPTIONS) private readonly options: ConversationRuntimeOptions,
    private readonly cronLock: CronLockService,
    private readonly role: InstanceRoleService,
    private readonly alarms: ConversationAlarms,
    // The retention of the link tables (`conv_message_ref`, `conv_link_code`): absent in a hand-built maintenance (the module always provides it).
    @Optional() private readonly links: ConversationLinkMaintenance | null | undefined,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.options.background || !this.role.isWorker()) return;
    this.timer = setTimeout(() => void this.tick().finally(() => this.schedule()), 60_000);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private schedule(): void {
    if (this.timer === null) return;
    this.timer = setTimeout(() => void this.tick().finally(() => this.schedule()), 3_600_000);
    this.timer.unref?.();
  }

  /** One pass: the purge when it is due (once a day, whichever worker gets there first). Never throws. */
  async tick(): Promise<void> {
    await this.cronLock
      .runIfDue('conversation.purge', DAY_MS, async () => {
        await this.purge().catch((error: unknown) => this.logger.warn(`purge failed (${error instanceof Error ? error.name : 'error'})`));
      })
      .catch(() => undefined);
  }

  async purge(now = Date.now(), limits: PurgeLimits = { batch: BATCH, maxBatches: MAX_BATCHES }): Promise<PurgeCounts> {
    const ticketCutoff = now - this.config.ticketRetentionMs();
    const deliveryCutoff = now - this.config.deliveryRetentionMs();
    const closed = await this.purgeClosedConversations(ticketCutoff, now, limits);
    const idleCut = { now, ticketCutoff, idleCutoff: now - this.config.idleRetentionMs(), capCutoff: now - this.config.maxRetentionMs() };
    const idle = await this.index.purgeIdle(idleCut, limits);
    const orphanTickets = await this.index.purgeOrphanTickets(now - this.config.deliveryLeaseMs());
    const { unindexed, unregisteredRecipients } = await this.reportIndex(limits);
    const deliveries = await this.purgeDeliveries(deliveryCutoff, now);
    const handles = (await this.handles.delete({ expiresAt: LessThan(deliveryCutoff) })).affected ?? 0;
    const linkRows = this.links ? await this.links.purge(now) : { messageRefs: 0, linkCodes: 0 };
    const counts = { ...closed, deliveries, handles, ...linkRows, idle, orphanTickets, unindexed, unregisteredRecipients };
    // `linkCodes` is traced as `expiredLinks`: the sanitizer redacts any field whose name ends in « code(s) » (a count of rows is not a secret).
    const { linkCodes, ...traced } = counts;
    this.log.trace('conversation.purge', 'ok', { ...traced, expiredLinks: linkCodes });
    return counts;
  }

  /**
   * Forgets conversations of tickets for good, by id (the app deleted what they were about, e.g. a project): every CLOSED ticket of each
   * conversation (question texts and answers), its idle snapshot, its card handles and its index rows go, whatever their age. A conversation
   * with something still live (an open ticket, an outcome still being handed over, a snapshot awake or under lease) is left whole and counted
   * in `open`: the app cancels its tickets, then calls again. Conditional statements only (the same as the daily purge); unknown ids are
   * ignored: idempotent. Traces `conversation.forget` (counts only).
   */
  async forget(conversationIds: readonly string[], now = Date.now()): Promise<ForgetCounts> {
    const counts: ForgetCounts = { forgotten: 0, tickets: 0, open: 0 };
    const wanted = [...new Set(conversationIds.filter((id) => typeof id === 'string' && id.length > 0 && id.length <= FORGET_ID_MAX))];
    const { tickets } = this;
    for (const conversationId of wanted) {
      // No age limit: every closed ticket is forgettable (the cutoff is past any expiry).
      const done = tickets ? await this.purgeConversation(tickets, conversationId, Number.MAX_SAFE_INTEGER, now) : { snapshot: false, tickets: 0 };
      const left = (tickets ? await tickets.count({ where: { conversationId } }) : 0) + (await this.snapshots.count({ where: { conversationId } }));
      if (left > 0) {
        counts.open += 1;
        continue;
      }
      await this.handles.delete({ conversationId });
      await this.index.dropIndex(conversationId);
      if (done.snapshot || done.tickets > 0) counts.forgotten += 1;
      counts.tickets += done.tickets;
    }
    this.log.trace('conversation.forget', counts.open > 0 ? 'info' : 'ok', { ...counts });
    return counts;
  }

  /** What the index cannot find an account for: counted, traced (a violation while any remain), logged (counts only) and raised on the health state. */
  private async reportIndex(limits: PurgeLimits): Promise<{ unindexed: number; unregisteredRecipients: number }> {
    const unindexed = await this.index.countUnindexed();
    const unregisteredRecipients = await this.index.countUnregisteredRecipients(limits);
    this.alarms.setUnindexed(unindexed);
    this.alarms.setUnregisteredRecipients(unregisteredRecipients);
    this.log.trace('conversation.unindexed', unindexed > 0 ? 'violation' : 'ok', { count: unindexed });
    this.log.trace('conversation.recipients.unregistered', unregisteredRecipients > 0 ? 'violation' : 'ok', { count: unregisteredRecipients });
    if (unindexed > 0) this.logger.warn(`${unindexed} conversation snapshot(s) are not registered for any account: an erasure cannot find them (open conversations through ConversationRegistry)`);
    if (unregisteredRecipients > 0) this.logger.warn(`${unregisteredRecipients} open-ticket recipient(s) are not registered for their conversation: an erasure cannot find them (ask through ConversationRegistry.ask)`);
    return { unindexed, unregisteredRecipients };
  }

  private async purgeDeliveries(cutoff: number, now: number): Promise<number> {
    const delivered = await this.deliveries.delete({ state: 'delivered', updatedAt: LessThan(cutoff) });
    const lapsed = await this.deliveries.delete({ state: 'reserved', reservedUntil: LessThan(now), updatedAt: LessThan(cutoff) });
    return (delivered.affected ?? 0) + (lapsed.affected ?? 0);
  }

  private async purgeClosedConversations(cutoff: number, now: number, limits: PurgeLimits): Promise<{ conversations: number; tickets: number }> {
    const total = { conversations: 0, tickets: 0 };
    const { tickets } = this;
    if (!tickets) return total; // `@Optional()` gives undefined when the repository is not registered
    let after = '';
    for (let page = 0; page < limits.maxBatches; page += 1) {
      const candidates = await this.candidatesAfter(tickets, after, cutoff, now, limits.batch);
      for (const conversationId of candidates) {
        const done = await this.purgeConversation(tickets, conversationId, cutoff, now);
        total.conversations += done.snapshot ? 1 : 0;
        total.tickets += done.tickets;
      }
      if (candidates.length < limits.batch) break;
      after = candidates[candidates.length - 1];
    }
    return total;
  }

  /** The next page of purgeable conversations after `after`: a closed expired ticket, no live ticket, no awake or leased snapshot. */
  private async candidatesAfter(tickets: Repository<VccTicketEntity>, after: string, cutoff: number, now: number, batch: number): Promise<string[]> {
    const rows = await tickets
      .createQueryBuilder('t')
      .select('t.conversationId', 'conversationId')
      .distinct(true)
      .where('t.expiresAt < :cutoff', { cutoff })
      .andWhere('t.status <> :open AND t.dispatchState <> :pending', { open: 'open', pending: 'pending' })
      .andWhere('t.conversationId > :after', { after })
      .andWhere((qb) => {
        const live = qb
          .subQuery()
          .select('1')
          .from(VccTicketEntity, 'l')
          .where('l.conversationId = t.conversationId')
          .andWhere('(l.status = :open OR l.dispatchState = :pending OR l.expiresAt >= :cutoff)')
          .getQuery();
        return `NOT EXISTS ${live}`;
      })
      .andWhere((qb) => {
        const busy = qb
          .subQuery()
          .select('1')
          .from(VccConversationSnapshotEntity, 's')
          .where('s.conversationId = t.conversationId')
          .andWhere('(s.wakeAt IS NOT NULL OR s.leaseUntil >= :now)')
          .getQuery();
        return `NOT EXISTS ${busy}`;
      })
      .setParameter('now', now)
      .orderBy('t.conversationId', 'ASC')
      .limit(batch)
      .getRawMany<{ conversationId: string }>();
    return rows.map((row) => row.conversationId);
  }

  private async purgeConversation(tickets: Repository<VccTicketEntity>, conversationId: string, cutoff: number, now: number): Promise<{ snapshot: boolean; tickets: number }> {
    const none = { snapshot: false, tickets: 0 };
    const live = await tickets
      .createQueryBuilder('t')
      .where('t.conversationId = :conversationId', { conversationId })
      .andWhere('(t.status = :open OR t.dispatchState = :pending OR t.expiresAt >= :cutoff)', { open: 'open', pending: 'pending', cutoff })
      .getCount();
    if (live > 0) return none;
    const header = await this.snapshots.findOne({ where: { conversationId } });
    const deleted = header === null ? false : await this.deleteIdleSnapshot(header, now);
    if (header !== null && !deleted) return none;
    const removed = await tickets
      .createQueryBuilder()
      .delete()
      .where('conversation_id = :conversationId AND status <> :open AND dispatch_state <> :pending AND expires_at < :cutoff', { conversationId, open: 'open', pending: 'pending', cutoff })
      .execute();
    await this.index.dropIndex(conversationId);
    return { snapshot: deleted, tickets: removed.affected ?? 0 };
  }

  /** True when the snapshot was idle (same revision, no wake due, no live lease) and is gone. */
  private async deleteIdleSnapshot(header: VccConversationSnapshotEntity, now: number): Promise<boolean> {
    const result = await this.snapshots
      .createQueryBuilder()
      .delete()
      .where('conversation_id = :id AND revision = :revision AND wake_at IS NULL AND (lease_until IS NULL OR lease_until < :now)', { id: header.conversationId, revision: header.revision, now })
      .execute();
    return result.affected === 1;
  }
}
