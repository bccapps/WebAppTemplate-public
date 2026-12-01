/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import type { Notice, Question, TicketClosure, TicketStatus } from '../core/types';
import type { NotifyRecipientResult } from '../notify/ConversationNotifier';

// The vocabulary of `ConversationApi` (lot CX0): the native types of the core (`Notice`, `Question`) and the module's own reports. The shapes keep the
// intent of the former `interaction` module (deleted)'s `UserInteractionService` so an app's migration is mechanical (README « Migration interaction → conversation »).

/** What a refusal of the API says: a code (and, for an invalid input, the field), never a value of the call. */
export type ConversationApiErrorCode =
  /** The question is malformed (`field`: `source`, `correlationId`, `recipients`, `question`). */
  | 'INVALID_QUESTION'
  /** No handler was bound to the question's kind (`onAnswer`), or it is bound to another source. */
  | 'UNKNOWN_QUESTION_KIND'
  /** An approval, a security or a `freshProof` question whose kind was bound without a gate (`onAnswer(…, { gate })`): nothing would make its answer effective. */
  | 'GATE_REQUIRED'
  /** A `freshProof` question without the app's step-up port. */
  | 'STEP_UP_UNAVAILABLE'
  /** None of the recipients is an active account. */
  | 'NO_RECIPIENT'
  /** The core did not open the question (it refused the `ask`). */
  | 'ASK_REFUSED'
  /** A malformed argument (`field`). */
  | 'INVALID_INPUT'
  /** `onAnswer` for a kind already bound. */
  | 'KIND_TAKEN'
  /** `notifyAdmins` with a directory that cannot list the administrators (`ConversationDirectory.adminUserIds`). */
  | 'ADMIN_DIRECTORY_MISSING'
  /** `notifyAdmins`: the directory's listing failed (threw, or answered something else than a list): never taken for « no administrator ». */
  | 'ADMIN_DIRECTORY_FAILED';

export class ConversationApiError extends Error {
  constructor(
    readonly code: ConversationApiErrorCode,
    readonly field?: string,
  ) {
    super(field === undefined ? code : `${code} (${field})`);
    this.name = 'ConversationApiError';
  }
}

/**
 * One recipient's outcome of a notice: the notifier's result, with its summary (`delivered`: an external channel sent it; `inapp_only`; `inactive`: nothing
 * written; `failed`: an error stopped it, traced as a violation: count it as a failure, never as an inactive account).
 */
export interface ConversationNotifyReport extends NotifyRecipientResult {
  outcome: 'delivered' | 'inapp_only' | 'inactive' | 'failed';
}

/** A question as `ask` opened it (server side only, never a DTO). `id` is the ticket's opaque handle: what the app stores, the routes and the front use. */
export interface ConversationAskedTicket {
  id: string;
  conversationId: string;
  kind: string;
  source: string;
  correlationId: string;
  status: TicketStatus;
  expiresAt: number;
  /** The accounts asked (active ones only). */
  recipients: number[];
}

/** An answer a gate judges, before it is effective. `ticketId` is the handle `ask` returned. */
export interface ConversationPendingAnswer {
  ticketId: string;
  conversationId: string;
  kind: string;
  source: string;
  correlationId: string;
  actionId: string;
  /** The channel it came through (`inapp`…). */
  via: string;
  /** The answering account. */
  answeredBy: number;
  /** The question demands a recent proof of identity: `check` runs before it is spent, `apply` after. */
  freshProof: boolean;
}

/** The outcome of a closed question, handed to the kind's handler at least once (idempotent by `ticketId`, the handle). */
export interface ConversationAnswerOutcome {
  ticketId: string;
  conversationId: string;
  kind: string;
  source: string;
  correlationId: string;
  status: TicketClosure;
  /** Non-null iff `answered`. */
  actionId: string | null;
  via: string | null;
  answeredBy: number | null;
  at: Date;
}

export type ConversationAnswerHandler = (outcome: ConversationAnswerOutcome) => Promise<void> | void;

/**
 * Makes the answers of a kind effective and atomic with the app's state: `check` (no effect; a throw refuses, its `code` is the reason the person gets in
 * `409 ANSWER_REFUSED`), then, under the core's claim on the ticket, `apply` (a throw refuses: the ticket stays open; `isUncertain(error)`: the effect may
 * still land, the claim is kept). The shape of `interaction`'s `InteractionAnswerGate` (`mcp-access`'s `answerGate()` plugs in as it is).
 */
export interface ConversationAnswerGate {
  check?(answer: ConversationPendingAnswer): Promise<void>;
  apply(answer: ConversationPendingAnswer): Promise<void>;
  /** Bound of `apply`, 1 s to 120 s (default 30 s). */
  timeoutMs?: number;
  isUncertain?(error: unknown): boolean;
}

/** Why a question's recipients are told (the core's reasons). */
export type QuestionNoticeReason = 'opened' | 'reopened' | 'reminder';

export interface ConversationAnswerOptions {
  /** The ONE source this kind's questions may come from: an `ask` from another source is refused, a ticket of another source never reaches the handler. */
  source: string;
  gate?: ConversationAnswerGate;
  /**
   * The box entry (and external notice) of a question of this kind, or `null` for none (the live event and the tickets list still show it). Default: a
   * fixed « a question awaits your answer » with the question's link — never its summary, which stays in the app (the `pending_only` of `mcp-access`).
   */
  notice?: (question: Question, reason: QuestionNoticeReason) => Notice | null;
}
