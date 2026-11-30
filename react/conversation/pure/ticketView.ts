/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// What the question modal shows, decided from the ticket and the clock (no React here, so it is testable without a DOM).
import { CONVERSATION_ERROR_CODES, type ConversationErrorCode, type ConversationTicketDto } from '../types/conversationTypes';
import { secondsLeft } from './text';

/** The countdown turns urgent below this many seconds. */
export const URGENT_SECONDS = 60;

export interface TicketView {
  /** Still answerable now: open and not past its expiry. */
  open: boolean;
  secondsLeft: number;
  urgent: boolean;
  /** The answer needs a step-up proof but the app registered no step-up UI: no action can be sent. */
  stepUpMissing: boolean;
  /** Some action may not be answered from the in-app channel (shown disabled with the channels that can). */
  hasForeignAction: boolean;
  /** The label key of the outcome of a closed question. */
  outcomeKey: string;
}

export function viewOf(ticket: ConversationTicketDto, now: number, hasStepUp: boolean): TicketView {
  const left = secondsLeft(ticket.expiresAt, now);
  const open = ticket.status === 'open' && left > 0;
  return {
    open,
    secondsLeft: left,
    urgent: left < URGENT_SECONDS,
    stepUpMissing: ticket.freshProofRequired && !hasStepUp,
    hasForeignAction: ticket.actions.some((action) => !action.allowedHere),
    outcomeKey: `conversation.ticket.outcome.${ticket.status === 'open' ? 'expired' : ticket.status}`,
  };
}

/** The label key of an error code (`UNKNOWN` and any code the front does not know show the generic label). */
export function errorLabelKey(code: string): string {
  return `conversation.ticket.error.${(CONVERSATION_ERROR_CODES as readonly string[]).includes(code) ? code : 'UNKNOWN'}`;
}

export type { ConversationErrorCode };
