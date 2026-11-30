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
import type { Repository } from 'typeorm';
import { VccTicketEntity, type GateResult, type GateVerdict, type HandlerContext, type Ticket, type TicketAnswer, type TicketOutcome } from '../core/kits/nest';
import type { ConversationRuntimeOptions } from '../conversationOptions';
import { CONVERSATION_LOG, CONVERSATION_OPTIONS, type ConversationLog, type ConversationQuestionErasureHook } from '../ports';
import { encodeTicketHandle } from '../tickets/ticketHandle';
import type { ConversationAnswerOutcome, ConversationPendingAnswer } from './apiTypes';
import { ConversationAnswerBindings, type AnswerBinding } from './ConversationAnswerBindings';
import { ConversationQuestionNotices } from './ConversationQuestionNotices';
import { sourceOfQuestionConversation } from './questionKeys';

/** Refusal codes of the handlers themselves (the person gets `409 ANSWER_REFUSED { reason }`). */
export const NO_HANDLER = 'NO_HANDLER';
export const UNKNOWN_TICKET = 'UNKNOWN_TICKET';
export const NOT_AN_ACCOUNT = 'NOT_AN_ACCOUNT';
/** An answer without an action (free text): the questions of the API offer actions only. */
export const NO_ACTION = 'NO_ACTION';
/** A handler that threw on an outcome the erasure of its question handed over (nothing retries it: the tickets are gone). */
export const HANDOVER_FAILED = 'HANDOVER_FAILED';
const REFUSED = 'ANSWER_REFUSED';

/** The kit's ticket body, `null` when unreadable. */
export function parseStoredTicket(body: string): Ticket | null {
  try {
    const ticket = JSON.parse(body) as Ticket;
    return ticket && typeof ticket === 'object' && typeof ticket.id === 'string' && ticket.question && Array.isArray(ticket.recipients) ? ticket : null;
  } catch {
    return null;
  }
}

/** A gate's refusal as a code of the core: the error's own `code` (upper-cased, `approval_closed` → `APPROVAL_CLOSED`), `ANSWER_REFUSED` for anything else. */
export function refusalCodeOf(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && /^[A-Za-z][A-Za-z0-9_]{1,40}$/.test(code) ? code.toUpperCase() : REFUSED;
}

interface Located {
  binding: AnswerBinding;
  ticket: Ticket;
  handle: string;
}

/**
 * The kit's gate handlers for the questions `ConversationApi` asks (`HostHandlers`: `checkAnswer`, `applyAnswer`, `dispatchOutcome`, `notifyTicket`), installed
 * by the module when the app gives no `handlers` class of its own (an app that has one delegates its `q:` conversations to this class). Every decision is
 * routed by the ticket's OWN facts (the kit's row, never the request): its question's kind must be bound (`onAnswer`) to the very source of the question AND
 * of its conversation (`q:<source>:…`), else the answer is refused (`NO_HANDLER`) and the outcome never reaches a handler (fail closed). It also takes what
 * the erasure of a question's only account owed the app (`onQuestionErased`, `ConversationQuestionErasureHook`): an app class that delegates its `q:`
 * conversations here forwards that method too.
 */
@Injectable()
export class ConversationApiHandlers implements ConversationQuestionErasureHook {
  constructor(
    private readonly bindings: ConversationAnswerBindings,
    private readonly notices: ConversationQuestionNotices,
    @Inject(CONVERSATION_OPTIONS) private readonly options: ConversationRuntimeOptions,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
    @Optional() @InjectRepository(VccTicketEntity) private readonly tickets?: Repository<VccTicketEntity>,
  ) {}

  async checkAnswer(ticketId: string, _updateRef: string, answer: TicketAnswer, context: HandlerContext): Promise<GateVerdict> {
    const located = await this.locate(context.conversationId, ticketId);
    if (located === null) return this.refuse({ type: 'refuse', code: NO_HANDLER }, context);
    const pending = this.pendingOf(located, context.conversationId, answer);
    if (typeof pending === 'string') return this.refuse({ type: 'refuse', code: pending }, context);
    try {
      await located.binding.gate?.check?.(pending);
      return { type: 'allow' };
    } catch (error) {
      return this.refuse({ type: 'refuse', code: refusalCodeOf(error) }, context);
    }
  }

  async applyAnswer(ticketId: string, answer: TicketAnswer, _until: number, context: HandlerContext): Promise<GateResult> {
    const located = await this.locate(context.conversationId, ticketId);
    if (located === null) return { type: 'refused', code: NO_HANDLER };
    const pending = this.pendingOf(located, context.conversationId, answer);
    if (typeof pending === 'string') return { type: 'refused', code: pending };
    const gate = located.binding.gate;
    if (gate === null) return { type: 'applied' };
    try {
      await gate.apply(pending);
      return { type: 'applied' };
    } catch (error) {
      if (safeUncertain(gate.isUncertain, error)) return { type: 'uncertain' };
      return { type: 'refused', code: refusalCodeOf(error) };
    }
  }

  /** Hands the outcome to the kind's handler; `true` once it took it (the core retries otherwise). Never for a ticket whose kind is bound to another source. */
  async dispatchOutcome(outcome: TicketOutcome, _attempt: number, context: HandlerContext): Promise<boolean> {
    const binding = this.bindingFor(context.conversationId, outcome.kind, outcome.source);
    if (binding === null) {
      this.log.trace('conversation.api.outcome', 'violation', { code: NO_HANDLER, closure: outcome.closure });
      return false;
    }
    await binding.handler(this.outcomeOf(outcome, context.conversationId));
    this.log.trace('conversation.api.outcome', 'ok', { closure: outcome.closure, kind: outcome.kind });
    return true;
  }

  /**
   * The erasure of a question's only account deleted its conversation: each outcome its tickets still owed (an open ticket's `cancelled`, reason
   * `user_deleted`; a closed ticket's outcome not handed over yet) goes to the kind's handler under the rule of `dispatchOutcome` (the kind bound to the
   * source of the ticket AND of its conversation). Never throws: a handler's failure is a violation (`HANDOVER_FAILED`), the next outcome still goes.
   */
  async onQuestionErased(conversationId: string, outcomes: readonly TicketOutcome[]): Promise<void> {
    for (const outcome of outcomes) {
      const binding = this.bindingFor(conversationId, outcome.kind, outcome.source);
      if (binding === null) {
        this.log.trace('conversation.api.outcome', 'violation', { code: NO_HANDLER, closure: outcome.closure, erased: true });
        continue;
      }
      try {
        await binding.handler(this.outcomeOf(outcome, conversationId));
        this.log.trace('conversation.api.outcome', 'ok', { closure: outcome.closure, kind: outcome.kind, erased: true });
      } catch {
        this.log.trace('conversation.api.outcome', 'violation', { code: HANDOVER_FAILED, closure: outcome.closure, kind: outcome.kind, erased: true });
      }
    }
  }

  async notifyTicket(ticketId: string, recipients: readonly string[], reason: string, context: HandlerContext): Promise<void> {
    const located = await this.locate(context.conversationId, ticketId);
    if (located === null || !isReason(reason)) return;
    this.notices.tell(located.binding, located.ticket.question, located.handle, recipients, reason, located.ticket.status);
  }

  /** The bound kind of a question's ticket, read from the kit's row; `null` for a ticket of no question, of an unbound kind or of a mismatched source. */
  private async locate(conversationId: string, ticketId: string): Promise<Located | null> {
    const row = this.tickets === undefined ? null : await this.tickets.findOne({ where: { conversationId, id: ticketId } });
    const ticket = row === null ? null : parseStoredTicket(row.body);
    if (ticket === null || ticket.id !== ticketId) return null;
    const binding = this.bindingFor(conversationId, ticket.question.kind, ticket.question.source);
    return binding === null ? null : { binding, ticket, handle: encodeTicketHandle({ conversationId, ticketId }) };
  }

  private bindingFor(conversationId: string, kind: string, source: string): AnswerBinding | null {
    return sourceOfQuestionConversation(conversationId) === source ? this.bindings.of(kind, source) : null;
  }

  /** The answer as a gate judges it, or the refusal code when it cannot be one (not an account, no action). */
  private pendingOf({ ticket, handle }: Located, conversationId: string, answer: TicketAnswer): ConversationPendingAnswer | string {
    const answeredBy = this.options.participants.userOf(answer.answeredBy);
    if (answeredBy === null) return NOT_AN_ACCOUNT;
    if (typeof answer.actionId !== 'string') return NO_ACTION;
    const { kind, source, correlationId, freshProof } = ticket.question;
    return { ticketId: handle, conversationId, kind, source, correlationId, actionId: answer.actionId, via: answer.via, answeredBy, freshProof: freshProof === true };
  }

  private outcomeOf(outcome: TicketOutcome, conversationId: string): ConversationAnswerOutcome {
    const { kind, source, correlationId, closure, answer } = outcome;
    return {
      ticketId: encodeTicketHandle({ conversationId, ticketId: outcome.ticketId }),
      conversationId,
      kind,
      source,
      correlationId,
      status: closure,
      actionId: answer?.actionId ?? null,
      via: answer?.via ?? null,
      answeredBy: answer === undefined ? null : this.options.participants.userOf(answer.answeredBy),
      at: new Date(outcome.at),
    };
  }

  private refuse(verdict: Extract<GateVerdict, { type: 'refuse' }>, context: HandlerContext): GateVerdict {
    this.log.trace('conversation.api.answer', 'info', { conversationId: context.conversationId, code: verdict.code });
    return verdict;
  }
}

function isReason(reason: string): reason is 'opened' | 'reopened' | 'reminder' | 'closed' {
  return reason === 'opened' || reason === 'reopened' || reason === 'reminder' || reason === 'closed';
}

function safeUncertain(isUncertain: ((error: unknown) => boolean) | undefined, error: unknown): boolean {
  try {
    return isUncertain?.(error) === true;
  } catch {
    return true;
  }
}
