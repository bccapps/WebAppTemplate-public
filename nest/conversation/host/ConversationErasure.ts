/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable, Logger, Optional, type Type } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import { ConversationHost, VccConversationSnapshotEntity, VccTicketEntity, type EngineEvent, type Ticket, type TicketOutcome } from '../core/kits/nest';
import { sourceOfQuestionConversation } from '../api/questionKeys';
import type { ConversationRuntimeOptions } from '../conversationOptions';
import { ConvConversationAccountEntity } from '../entities/ConvConversationAccountEntity';
import { ConvConversationEntity } from '../entities/ConvConversationEntity';
import {
  CONVERSATION_HANDLERS_CLASS,
  CONVERSATION_LOG,
  CONVERSATION_OPTIONS,
  CONVERSATION_PARTICIPANT_ERASURE,
  type ConversationLog,
  type ConversationParticipantErasure,
  type ConversationQuestionErasureHook,
} from '../ports';
import { ConversationAlarms } from './ConversationAlarms';

/** What one erasure did, in rows (never a value). */
export interface ErasureCounts {
  /** Conversations deleted whole (snapshot, ticket bodies, index row): the account was the only one they involved. */
  conversations: number;
  /** Ticket rows deleted with them. */
  tickets: number;
  /** Conversations that involve other accounts too: kept for them, the erased account's link removed. */
  shared: number;
  /** Links of the account removed. */
  links: number;
  /** Open tickets of shared conversations the person was revoked from (the core's `revoke`). */
  revoked: number;
}

/** Tunables of one erasure (tests lower them; the defaults are the production values). */
export interface ErasureLimits {
  /** Links read per page. */
  page: number;
}

/** Open tickets of one shared conversation read for the revoke (a conversation holds a handful). */
const REVOKE_TICKETS_MAX = 200;
/** Pages in a row that remove no link before the erasure gives up: a page that makes no progress would be read forever. */
const MAX_STALLED_PAGES = 3;

/**
 * The conversation of `table` has no account other than `:userId`: evaluated by the very statement that deletes, so a link added meanwhile saves
 * the conversation. Built with the query builder (the table gets its schema), never from a bare table name.
 */
function noOtherAccount(manager: EntityManager, table: string): string {
  const other = manager.createQueryBuilder().select('1').from(ConvConversationAccountEntity, 'o').where(`o.conversationId = ${table}.conversation_id`).andWhere('o.userId <> :userId').getQuery();
  return `NOT EXISTS (${other})`;
}

/** The reason of the `cancelled` outcome an erasure hands over for a question that was still open (the `interaction` module's own). */
export const ERASED_QUESTION_REASON = 'user_deleted';

function parseTicketBody(body: string): Ticket | null {
  try {
    const ticket = JSON.parse(body) as Ticket;
    return ticket && typeof ticket === 'object' && typeof ticket.id === 'string' && ticket.question && typeof ticket.question === 'object' ? ticket : null;
  } catch {
    return null;
  }
}

/**
 * What the tickets of a question's conversation still owe the app when the erasure deletes it: a `cancelled` outcome for each OPEN ticket (its only account is
 * gone, reason `ERASED_QUESTION_REASON`), and the outcome of a CLOSED ticket the core has not handed over yet (`dispatch.state` `pending`). Unreadable bodies
 * and closed tickets already handed over (or given up) owe nothing.
 */
export function outcomesOwedOnErasure(bodies: readonly string[], now: number): TicketOutcome[] {
  return bodies.flatMap((body): TicketOutcome[] => {
    const ticket = parseTicketBody(body);
    if (ticket === null) return [];
    const { kind, source, correlationId } = ticket.question;
    const base = { ticketId: ticket.id, kind, source, correlationId };
    if (ticket.status === 'open') return [{ ...base, closure: 'cancelled', at: now }];
    if (ticket.dispatch?.state !== 'pending') return [];
    if (ticket.status === 'answered') return ticket.answer ? [{ ...base, closure: 'answered', answer: ticket.answer, at: ticket.answer.at }] : [];
    return [{ ...base, closure: ticket.status, at: ticket.status === 'expired' ? ticket.expiresAt : now }];
  });
}

function openTicketsOf(rows: VccTicketEntity[], participantId: string): string[] {
  return rows.flatMap((row) => {
    try {
      const ticket = JSON.parse(row.body) as Ticket;
      return Array.isArray(ticket.recipients) && ticket.recipients.includes(participantId) ? [row.id] : [];
    } catch {
      return [];
    }
  });
}

/**
 * The erasure of an account in the kit's tables. The kit offers no `forget`: `vcc_conversation_snapshot` holds the core's whole state (summaries,
 * free-text answers, the participants), `vcc_ticket.body` the ticket entire, and neither carries an account. So the module deletes a WHOLE
 * conversation when the erased account is the only one it involves, found through `conv_conversation_account` BY `user_id`. Each conversation is
 * handled in ONE transaction (the caller's when it passes a manager inside one, its own otherwise) behind a single GATE: `DELETE FROM
 * conv_conversation … AND NOT EXISTS (another account)`. Only when that statement took effect are the conversation's tickets, snapshot and the
 * account's link deleted, unconditionally: a link added meanwhile either lands before the gate (the conversation is kept) or after it (the whole
 * conversation is already gone), never in between, so a conversation is never half deleted.
 *
 * A conversation SHARED with other accounts is kept for them (the core state is one blob that cannot be edited per participant), but the person does
 * not stay in it: first they are REVOKED from every open ticket that names them (the core's `revoke` event, through `ConversationHost.submit`) and
 * the app's `participantErasure` hook is called (a later lot redacts the person's parts of the shared state there); only then is the link removed,
 * so a failure leaves the erasure retryable. The last account to leave deletes the conversation. Idempotent. A holder of the writer lease whose
 * conversation is deleted under it writes nothing (its conditional save finds no row), so nothing resurrects.
 *
 * It runs until no link of the account remains, however many conversations that is; what is left (a conversation that could not be processed) is
 * a `violation` `ERASURE_INCOMPLETE`, a warning in the log and a degraded health state, never a silent stop.
 *
 * A QUESTION's conversation (`q:<source>:…`) deleted whole still owes its app an outcome: when the kit's handlers class defines `onQuestionErased`
 * (`ConversationQuestionErasureHook`; the module's `ConversationApiHandlers` does), the gate's transaction reads what its tickets owe (an open ticket:
 * `cancelled`, reason `user_deleted`; a closed one not handed over yet: its outcome) and the hook gets them once the deletion is done, outside it.
 */
@Injectable()
export class ConversationErasure {
  private readonly logger = new Logger('ConversationErasure');
  /** Page size; a test lowers it to cross pages with a few rows. */
  limits: ErasureLimits = { page: 100 };

  constructor(
    @InjectRepository(ConvConversationAccountEntity) private readonly accounts: Repository<ConvConversationAccountEntity>,
    @Inject(CONVERSATION_OPTIONS) private readonly options: ConversationRuntimeOptions,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
    private readonly moduleRef: ModuleRef,
    @Inject(CONVERSATION_PARTICIPANT_ERASURE) private readonly hook: ConversationParticipantErasure | null,
    private readonly alarms: ConversationAlarms,
    // The kit's handlers class (the app's, else `ConversationApiHandlers`): resolved only to hand over what an erased question owed (`onQuestionErased`).
    @Optional() @Inject(CONVERSATION_HANDLERS_CLASS) private readonly handlersClass?: Type<unknown> | null,
  ) {}

  /** Erases `userId` from every registered conversation (inside `manager`'s transaction when given). Traces `conversation.erasure`. */
  async eraseAccount(userId: number, manager: EntityManager = this.accounts.manager): Promise<ErasureCounts> {
    const counts: ErasureCounts = { conversations: 0, tickets: 0, shared: 0, links: 0, revoked: 0 };
    try {
      await this.drain(manager, userId, counts);
      const remaining = await manager.getRepository(ConvConversationAccountEntity).countBy({ userId });
      if (remaining > 0) return this.incomplete(userId, counts, remaining);
    } catch (error) {
      this.alarms.erasureFailed(userId);
      this.logger.warn('an account erasure failed (ERASURE_FAILED)');
      this.log.trace('conversation.erasure', 'violation', { code: 'ERASURE_FAILED' });
      throw error;
    }
    this.alarms.erasureSucceeded(userId);
    this.log.trace('conversation.erasure', 'ok', { ...counts });
    return counts;
  }

  private incomplete(userId: number, counts: ErasureCounts, remaining: number): ErasureCounts {
    this.alarms.erasureFailed(userId);
    this.logger.warn(`an account erasure left ${remaining} conversation link(s) behind (ERASURE_INCOMPLETE)`);
    this.log.trace('conversation.erasure', 'violation', { code: 'ERASURE_INCOMPLETE', remaining, ...counts });
    return counts;
  }

  /** Page after page until no link is left; stops only after `MAX_STALLED_PAGES` pages in a row that removed nothing. */
  private async drain(manager: EntityManager, userId: number, counts: ErasureCounts): Promise<void> {
    let stalled = 0;
    for (;;) {
      const ids = await this.pageOf(manager, userId);
      if (ids.length === 0) return;
      const before = counts.links;
      for (const id of ids) await this.eraseConversation(manager, userId, id, counts);
      stalled = counts.links === before ? stalled + 1 : 0;
      if (stalled >= MAX_STALLED_PAGES) return;
    }
  }

  private async pageOf(manager: EntityManager, userId: number): Promise<string[]> {
    const rows = await manager.getRepository(ConvConversationAccountEntity).find({ where: { userId }, order: { conversationId: 'ASC' }, take: this.limits.page });
    return rows.map((row) => row.conversationId);
  }

  /**
   * One conversation: deleted whole when this account is its only one, otherwise the person leaves it (revoked, hook, link removed). What a deleted
   * question owed its app is handed over after the deletion (never inside its transaction: the app's handler may write through its own connection).
   */
  private async eraseConversation(manager: EntityManager, userId: number, id: string, counts: ErasureCounts): Promise<void> {
    const owed: TicketOutcome[] = [];
    if (!(await this.atomic(manager, (inner) => this.deleteIfSole(inner, userId, id, counts, owed)))) {
      counts.shared += 1;
      await this.releaseShared(manager, userId, id, counts);
      // Own link out, and the conversation with it when that was the last account (a concurrent erasure of the other account saw this one still there).
      await this.atomic(manager, async (inner) => {
        counts.links += (await inner.getRepository(ConvConversationAccountEntity).delete({ conversationId: id, userId })).affected ?? 0;
        await this.deleteIfSole(inner, userId, id, counts, owed);
      });
    }
    await this.handOver(id, owed);
  }

  /** The installed handlers class defines `onQuestionErased` (a prototype method: read without building the instance). */
  private hasQuestionHook(): boolean {
    const prototype = this.handlersClass?.prototype as Partial<ConversationQuestionErasureHook> | undefined;
    return typeof prototype?.onQuestionErased === 'function';
  }

  /** Hands what a deleted question's tickets owed to the handlers' `onQuestionErased`, once; a failure is a violation, never retried (the tickets are gone). */
  private async handOver(id: string, owed: readonly TicketOutcome[]): Promise<void> {
    if (owed.length === 0 || !this.handlersClass) return;
    try {
      const handlers = this.moduleRef.get<Partial<ConversationQuestionErasureHook>>(this.handlersClass, { strict: false });
      await handlers.onQuestionErased?.(id, owed);
      this.log.trace('conversation.erasure.question', 'ok', { outcomes: owed.length });
    } catch {
      this.logger.warn('an erased question\'s outcome was not handed over (QUESTION_HANDOVER_FAILED)');
      this.log.trace('conversation.erasure.question', 'violation', { code: 'QUESTION_HANDOVER_FAILED', outcomes: owed.length });
    }
  }

  /** `work` in one transaction: the caller's when `manager` is inside one, a new one otherwise. */
  private atomic<T>(manager: EntityManager, work: (inner: EntityManager) => Promise<T>): Promise<T> {
    return manager.queryRunner?.isTransactionActive ? work(manager) : manager.transaction(work);
  }

  /**
   * The gate, then the content. True when this account was the only one: the conversation's tickets, snapshot and this account's link are then
   * deleted without any further condition (the gate already decided, in the same transaction). A question's tickets are read first, in the same
   * transaction, for what they owe the app (`owed`, handed over once the transaction is done).
   */
  private async deleteIfSole(manager: EntityManager, userId: number, id: string, counts: ErasureCounts, owed: TicketOutcome[]): Promise<boolean> {
    if (!(await this.holdsAlone(manager, userId, id))) return false;
    if (this.options.kitTickets) {
      const tickets = manager.getRepository(VccTicketEntity);
      if (sourceOfQuestionConversation(id) !== null && this.hasQuestionHook()) {
        owed.push(...outcomesOwedOnErasure((await tickets.find({ where: { conversationId: id }, take: REVOKE_TICKETS_MAX })).map((row) => row.body), Date.now()));
      }
      counts.tickets += (await tickets.delete({ conversationId: id })).affected ?? 0;
    }
    await manager.getRepository(VccConversationSnapshotEntity).delete({ conversationId: id });
    counts.links += (await manager.getRepository(ConvConversationAccountEntity).delete({ conversationId: id, userId })).affected ?? 0;
    counts.conversations += 1;
    return true;
  }

  /** `DELETE FROM conv_conversation WHERE id AND NOT EXISTS (another account)`; a link whose index row is gone has no row to gate on: the test alone decides. */
  private async holdsAlone(manager: EntityManager, userId: number, id: string): Promise<boolean> {
    const index = manager.getRepository(ConvConversationEntity);
    const gate = await index
      .createQueryBuilder()
      .delete()
      .where(`conversation_id = :id AND ${noOtherAccount(manager, 'conv_conversation')}`)
      .setParameters({ id, userId })
      .execute();
    if ((gate.affected ?? 0) === 1) return true;
    if (await index.existsBy({ conversationId: id })) return false;
    return !(await manager.getRepository(ConvConversationAccountEntity).createQueryBuilder('a').where('a.conversationId = :id AND a.userId <> :userId', { id, userId }).getExists());
  }

  /** The person's open tickets of a shared conversation are revoked (their data stays in the core state for the others, the person does not stay a recipient), then the app's hook runs. */
  private async releaseShared(manager: EntityManager, userId: number, id: string, counts: ErasureCounts): Promise<void> {
    const participantId = this.options.participants.idOf(userId);
    counts.revoked += await this.revokeTickets(manager, id, participantId);
    await this.hook?.onParticipantErased(id, participantId);
  }

  private async revokeTickets(manager: EntityManager, id: string, participantId: string): Promise<number> {
    if (!this.options.kitTickets) return 0;
    const rows = await manager.getRepository(VccTicketEntity).find({ where: { conversationId: id, status: 'open' }, take: REVOKE_TICKETS_MAX });
    const ticketIds = openTicketsOf(rows, participantId);
    if (ticketIds.length === 0) return 0;
    const events: EngineEvent[] = ticketIds.map((ticketId) => ({ type: 'revoke' as const, t: Date.now(), ticketId, participantId }));
    await this.moduleRef.get(ConversationHost, { strict: false }).submit(id, events);
    return ticketIds.length;
  }
}
