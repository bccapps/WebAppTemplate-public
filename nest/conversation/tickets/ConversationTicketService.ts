/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import type { Repository } from 'typeorm';
import { EventStreamService } from '../../common/event-stream/EventStreamService';
import { ConversationBusyError, ConversationHost, VccTicketEntity, type EngineEvent, type Ticket } from '../core/kits/nest';
import type { ConversationRuntimeOptions } from '../conversationOptions';
import { ConvConversationAccountEntity } from '../entities/ConvConversationAccountEntity';
import { ConversationKeyService } from '../host/ConversationKeyService';
import {
  CONVERSATION_DIRECTORY,
  CONVERSATION_LOG,
  CONVERSATION_OPTIONS,
  CONVERSATION_STEP_UP,
  stepUpPurposeOf,
  type ConversationDirectory,
  type ConversationLog,
  type ConversationStepUp,
} from '../ports';
import { cycleRefusal, closedError, type AnswerContext } from './answerOutcome';
import { ConversationAnswerProofs } from './ConversationAnswerProofs';
import { ConversationTicketError } from './ConversationTicketError';
import type { AnswerBody } from './ticketBodies';
import { encodeTicketHandle, type TicketRef } from './ticketHandle';
import { CONVERSATION_TICKETS_TOPIC, INAPP_CHANNEL, toTicketDto, type ConversationTicketDto } from './ticketDto';
import type { ResolvedTicketRoutes } from './ticketPorts';

/** Most tickets one list returns. */
export const LIST_MAX = 100;

/** An answer of a person to a ticket. */
export interface TicketAnswerInput extends AnswerBody {
  userId: number;
  /** The ticket, by its full key (parsed from the handle of the path). */
  ref: TicketRef;
  /** The answering request: a step-up proof is bound to the session that sends it. */
  request: unknown;
}

/** A stored ticket: the core's whole `Ticket` (the row's `body`), with the key of its conversation. */
interface StoredTicket {
  conversationId: string;
  ticket: Ticket;
}

function parseBody(row: VccTicketEntity): StoredTicket | null {
  try {
    const ticket = JSON.parse(row.body) as Ticket;
    return ticket && typeof ticket === 'object' && ticket.id === row.id && Array.isArray(ticket.recipients) ? { conversationId: row.conversationId, ticket } : null;
  } catch {
    return null;
  }
}

/**
 * The routes' logic, with no HTTP in it. A ticket is a person's own when the conversation it lives in is REGISTERED for that account
 * (`conv_conversation_account`) AND the core's ticket names that account's participant as a recipient: anything else, an unknown id included,
 * is the same `NOT_FOUND`. An answer is never decided here: it is an `inbound` input of the person (`press` of the question's button) submitted
 * to the core through `ConversationHost.submit`, which refuses what is not allowed (not a recipient, closed, wrong channel, too weak an
 * assurance), runs the app's gate handlers (`checkAnswer` / `consumeProof` / `applyAnswer`) and writes the winner with ONE conditional
 * statement (first answer wins). This service only words the result. A ticket is addressed by its full key `(conversation, id)` (the id alone is only
 * unique per conversation): the routes carry the opaque handle of `ticketHandle.ts`.
 */
@Injectable()
export class ConversationTicketService {
  constructor(
    @InjectRepository(VccTicketEntity) private readonly tickets: Repository<VccTicketEntity>,
    private readonly moduleRef: ModuleRef,
    private readonly keys: ConversationKeyService,
    private readonly proofs: ConversationAnswerProofs,
    @Inject(CONVERSATION_DIRECTORY) private readonly directory: ConversationDirectory,
    @Inject(CONVERSATION_STEP_UP) private readonly stepUp: ConversationStepUp | null,
    @Inject(CONVERSATION_OPTIONS) private readonly options: ConversationRuntimeOptions,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
    @InjectRepository(ConvConversationAccountEntity) private readonly accounts: Repository<ConvConversationAccountEntity>,
    // `common`'s live stream, when the app has it: the other tabs and recipients of a closed question are told.
    @Optional() private readonly events?: EventStreamService,
  ) {}

  private get routes(): ResolvedTicketRoutes {
    if (this.options.tickets === null) throw new Error('[conversation] the tickets routes are not enabled (routes.tickets)');
    return this.options.tickets;
  }

  /** The person's open tickets (not answered, not expired), soonest expiry first. An account deactivated since sees none. */
  async list(userId: number): Promise<ConversationTicketDto[]> {
    if (!(await this.isActive(userId))) return [];
    const participant = this.options.participants.idOf(userId);
    const rows = await this.tickets
      .createQueryBuilder('t')
      .innerJoin(ConvConversationAccountEntity, 'a', 'a.conversationId = t.conversationId')
      .where('a.userId = :userId AND t.status = :open AND t.expiresAt > :now', { userId, open: 'open', now: Date.now() })
      .orderBy('t.expiresAt', 'ASC')
      .addOrderBy('t.id', 'ASC')
      .limit(LIST_MAX)
      .getMany();
    return rows.flatMap((row) => {
      const stored = parseBody(row);
      return stored !== null && stored.ticket.recipients.includes(participant) ? [toTicketDto(stored.ticket, participant, stored.conversationId)] : [];
    });
  }

  /** One ticket of the person; anyone else's, an unknown key and a deactivated account are the same `NOT_FOUND`. */
  async get(userId: number, ref: TicketRef): Promise<ConversationTicketDto> {
    if (!(await this.isActive(userId))) throw new ConversationTicketError('NOT_FOUND');
    const stored = await this.recipientTicket(userId, ref);
    return toTicketDto(stored.ticket, this.options.participants.idOf(userId), stored.conversationId);
  }

  private isActive(userId: number): Promise<boolean> {
    return this.directory.isActive(userId).catch(() => false);
  }

  /** Answers a ticket with one of its actions (see the class comment). Traces `conversation.ticket.answer`. */
  async answer(input: TicketAnswerInput): Promise<ConversationTicketDto> {
    const { ref } = input;
    try {
      const { dto, ticket } = await this.decide(input);
      await this.publishClosed(ref, ticket, dto.status);
      this.log.trace('conversation.ticket.answer', 'ok', { ...ref, via: INAPP_CHANNEL, stepUp: input.stepUpProof !== null });
      return dto;
    } catch (error) {
      const code = error instanceof ConversationTicketError ? error.code : 'INTERNAL';
      this.log.trace('conversation.ticket.answer', code === 'INTERNAL' ? 'violation' : 'info', { ...ref, via: INAPP_CHANNEL, code });
      throw error;
    }
  }

  /**
   * `ticket.closed` (id = the handle) to the accounts of the conversation that are RECIPIENTS of the ticket (a registered account that is not a recipient
   * is told nothing). Never fails the answer: the push is a courtesy, the next read tells the truth.
   */
  private async publishClosed(ref: TicketRef, ticket: Ticket, status: string): Promise<void> {
    if (this.events === undefined) return;
    try {
      const id = encodeTicketHandle(ref);
      for (const { userId } of await this.accounts.find({ where: { conversationId: ref.conversationId } })) {
        if (ticket.recipients.includes(this.options.participants.idOf(userId))) this.events.publish(CONVERSATION_TICKETS_TOPIC, { type: 'ticket.closed', id, data: { status } }, { userId });
      }
    } catch {
      // Nothing to do: see above.
    }
  }

  /** The ticket of this exact key `(conversation, id)` when the person is a registered account of its conversation AND one of its recipients. */
  private async recipientTicket(userId: number, ref: TicketRef): Promise<StoredTicket> {
    const row = await this.tickets
      .createQueryBuilder('t')
      .innerJoin(ConvConversationAccountEntity, 'a', 'a.conversationId = t.conversationId AND a.userId = :userId', { userId })
      .where('t.conversationId = :conversationId AND t.id = :ticketId', ref)
      .getOne();
    const stored = row === null ? null : parseBody(row);
    if (stored === null || !stored.ticket.recipients.includes(this.options.participants.idOf(userId))) throw new ConversationTicketError('NOT_FOUND');
    return stored;
  }

  private async decide(input: TicketAnswerInput): Promise<{ dto: ConversationTicketDto; ticket: Ticket }> {
    const { userId, ref } = input;
    const ticketId = ref.ticketId;
    const stored = await this.recipientTicket(userId, ref);
    // An account deactivated since the question was asked answers nothing (the same `NOT_FOUND` as a stranger).
    if (!(await this.isActive(userId))) throw new ConversationTicketError('NOT_FOUND');
    const context = await this.contextOf(stored, userId);
    this.precheck(stored.ticket, input, context);
    const updateRef = `${INAPP_CHANNEL}:${randomUUID()}`;
    const surface = input.surface ?? this.routes.surfaces[0];
    if (!this.routes.surfaces.includes(surface)) throw new ConversationTicketError('INVALID_INPUT', { field: 'surface' });
    const cycle = await this.submit(stored, input, updateRef, surface);
    const refusal = cycleRefusal(cycle, ticketId, updateRef, context);
    const fresh = await this.reread(stored);
    if (refusal !== null && refusal !== 'closed') throw refusal;
    if (refusal === 'closed') throw closedError(fresh, Date.now());
    return { dto: this.outcome(fresh, userId, stored.conversationId), ticket: fresh };
  }

  /** The step-up the question needs, worded for the person (the methods THEY have among the accepted ones). */
  private async contextOf({ conversationId, ticket }: StoredTicket, userId: number): Promise<AnswerContext> {
    const freshProof = ticket.question.freshProof === true;
    const mine = freshProof && this.stepUp !== null ? await this.stepUp.methods(userId).catch((): string[] => []) : [];
    return { freshProof, methods: mine.filter((method) => this.routes.freshProofMethods.includes(method)), purpose: stepUpPurposeOf(conversationId, ticket.id) };
  }

  /** What is certain before asking the core (the core decides anyway): the action exists, this channel may answer, the ticket is open, the proof is there. */
  private precheck(ticket: Ticket, input: TicketAnswerInput, context: AnswerContext): void {
    if (!ticket.question.actions.some((action) => action.id === input.actionId)) throw new ConversationTicketError('INVALID_INPUT', { field: 'actionId' });
    const answerableFrom = ticket.question.answerableFrom ?? [INAPP_CHANNEL];
    if (!answerableFrom.includes(INAPP_CHANNEL)) throw new ConversationTicketError('CHANNEL_NOT_ALLOWED', { required: answerableFrom });
    if (ticket.status !== 'open' || ticket.expiresAt <= Date.now()) throw closedError(ticket, Date.now());
    if (context.freshProof && input.stepUpProof === null) {
      this.log.trace('conversation.ticket.stepup', 'info', { ...input.ref, state: 'required' });
      throw new ConversationTicketError('STEP_UP_REQUIRED', { methods: context.methods, purpose: context.purpose });
    }
  }

  private async submit(stored: StoredTicket, input: TicketAnswerInput, updateRef: string, surface: string): Promise<Awaited<ReturnType<ConversationHost['submit']>>> {
    const { ticket } = stored;
    const participantId = this.options.participants.idOf(input.userId);
    const carriesProof = ticket.question.freshProof === true && input.stepUpProof !== null;
    const pending = { proofId: input.stepUpProof as string, userId: input.userId, participantId, conversationId: stored.conversationId, ticketId: ticket.id, request: input.request };
    if (carriesProof && !this.proofs.stash(updateRef, pending)) throw new ConversationTicketError('IN_PROGRESS');
    const actionIndex = ticket.question.actions.findIndex((action) => action.id === input.actionId);
    const event: EngineEvent = {
      type: 'inbound',
      inbound: {
        t: Date.now(),
        channel: INAPP_CHANNEL,
        surface,
        sender: { ref: this.keys.refHasher().ref(INAPP_CHANNEL, String(input.userId)), participantId, assurance: carriesProof ? 'stepUp' : 'session' },
        trust: 'member',
        updateRef,
        input: { type: 'press', cardRef: ticket.id, actionIndex },
      },
    };
    try {
      return await this.moduleRef.get(ConversationHost, { strict: false }).submit(stored.conversationId, [event]);
    } catch (error) {
      if (error instanceof ConversationBusyError) throw new ConversationTicketError('IN_PROGRESS');
      throw error;
    } finally {
      this.proofs.clear(updateRef);
    }
  }

  private async reread(stored: StoredTicket): Promise<Ticket> {
    const row = await this.tickets.findOneBy({ conversationId: stored.conversationId, id: stored.ticket.id });
    return (row === null ? null : parseBody(row)?.ticket) ?? stored.ticket;
  }

  /** The stored ticket after the cycle: answered (by this person: done; by another: first answer wins), still open (nobody said why), closed otherwise. */
  private outcome(ticket: Ticket, userId: number, conversationId: string): ConversationTicketDto {
    const participant = this.options.participants.idOf(userId);
    if (ticket.status === 'answered') {
      if (ticket.answer?.answeredBy !== participant) throw closedError(ticket, Date.now());
      return toTicketDto(ticket, participant, conversationId);
    }
    if (ticket.status === 'open') throw new ConversationTicketError('ANSWER_REFUSED', { reason: 'NOT_APPLIED' });
    throw closedError(ticket, Date.now());
  }
}
