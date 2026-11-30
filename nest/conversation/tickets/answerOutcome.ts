/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import type { CycleResult, EngineEvent, Ticket } from '../core/kits/nest';
import { ConversationTicketError } from './ConversationTicketError';

/** What the answering route needs to word a step-up refusal. */
export interface AnswerContext {
  freshProof: boolean;
  methods: string[];
  purpose: string;
}

/** A refusal code of an app's gate: kept when it is a plain code (`ALREADY_HANDLED`), else a generic one (never free text from a handler). */
export function gateCode(code: unknown): string {
  return typeof code === 'string' && /^[A-Z][A-Z0-9_]{1,40}$/.test(code) ? code : 'ERROR';
}

const stepUpRequired = (context: AnswerContext): ConversationTicketError => new ConversationTicketError('STEP_UP_REQUIRED', { methods: context.methods, purpose: context.purpose });

/**
 * What the core refused an input for (`resolved { reject }`), as the route's error. `ticketClosed` is not worded here: the stored ticket says
 * why it is closed (`closedError`), so it is returned as `'closed'`.
 */
export function rejectError(reason: string, context: AnswerContext): ConversationTicketError | 'closed' {
  switch (reason) {
    case 'ticketClosed':
      return 'closed';
    case 'unknownCard':
    case 'notRecipient':
      return new ConversationTicketError('NOT_FOUND');
    case 'invalidAnswer':
      return new ConversationTicketError('INVALID_INPUT', { field: 'actionId' });
    case 'channelNotAllowed':
      return new ConversationTicketError('CHANNEL_NOT_ALLOWED');
    case 'freshProof':
      return new ConversationTicketError('CHANNEL_NOT_ALLOWED', { reason: 'SURFACE' });
    case 'assurance':
      return context.freshProof ? stepUpRequired(context) : new ConversationTicketError('ANSWER_REFUSED', { reason: 'ASSURANCE' });
    case 'ticketBusy':
      return new ConversationTicketError('IN_PROGRESS');
    default:
      return new ConversationTicketError('ANSWER_REFUSED', { reason: gateCode(reason.toUpperCase()) });
  }
}

/** The refusal an event the kit fed the core holds (the gate said no, the proof was not valid, the effect failed or is uncertain), or null. */
function refusalOfEvent(event: EngineEvent, ticketId: string, updateRef: string, context: AnswerContext): ConversationTicketError | null {
  if (event.type === 'answerChecked' && event.ticketId === ticketId && event.updateRef === updateRef && event.verdict.type === 'refuse') {
    return new ConversationTicketError('ANSWER_REFUSED', { reason: gateCode(event.verdict.code) });
  }
  if (event.type === 'proofConsumed' && event.ticketId === ticketId && !event.valid) return stepUpRequired(context);
  if (event.type === 'answerApplied' && event.ticketId === ticketId) {
    if (event.result.type === 'refused') return new ConversationTicketError('ANSWER_REFUSED', { reason: gateCode(event.result.code) });
    if (event.result.type === 'uncertain') return new ConversationTicketError('IN_PROGRESS');
  }
  return null;
}

/**
 * What the cycle of one answer says against it, in the order things happen: the core's own refusal of the input, then the verdicts the host's
 * handlers gave. `null`: nothing was said against it (the stored ticket then tells whether it won: first answer wins).
 */
export function cycleRefusal(cycle: CycleResult, ticketId: string, updateRef: string, context: AnswerContext): ConversationTicketError | 'closed' | null {
  for (const action of cycle.actions) {
    if (action.type === 'resolved' && action.resolution.type === 'reject' && action.resolution.updateRef === updateRef) return rejectError(action.resolution.reason, context);
  }
  for (const event of cycle.fed) {
    const refusal = refusalOfEvent(event, ticketId, updateRef, context);
    if (refusal !== null) return refusal;
  }
  return null;
}

/** Why a ticket cannot be answered any more. */
export function closedError(ticket: Ticket, now: number): ConversationTicketError {
  if (ticket.status === 'answered') return new ConversationTicketError('ALREADY_ANSWERED', { via: ticket.answer?.via ?? '', at: ticket.answer ? new Date(ticket.answer.at).toISOString() : '' });
  if (ticket.status === 'cancelled') return new ConversationTicketError('CANCELLED');
  if (ticket.status === 'expired' || ticket.expiresAt <= now) return new ConversationTicketError('EXPIRED');
  return new ConversationTicketError('ALREADY_ANSWERED', { via: '', at: '' });
}
