/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Shapes exchanged with the `tickets` routes of `nest/conversation` (README, « Endpoints exposés »). Mirrors the back DTOs; no logic here.

/** A text of the core: a translation key with NAMED parameters, or a text the server already rendered. Never HTML. */
export type ConversationText = { key: string; params?: Record<string, string | number | boolean> } | { raw: string };

export interface ConversationActionDto {
  id: string;
  label: ConversationText;
  style: 'primary' | 'danger' | 'neutral' | string;
  /** The in-app channel may answer with this action. */
  allowedHere: boolean;
}

/**
 * The opaque identifier of a question: a ticket id is only unique per conversation, so the server names a ticket by a HANDLE that holds both parts
 * (`<base64url(conversationId)>.<base64url(ticketId)>`). Never build or parse one here: take it from `ConversationTicketDto.id` and give it back as is
 * (the bare ticket id of the app is NOT a handle and is a `NOT_FOUND`).
 */
export type ConversationTicketHandle = string;

/** A question as its recipient sees it. */
export interface ConversationTicketDto {
  /** The question's handle (the identifier of every call, live event and modal of this module). */
  id: ConversationTicketHandle;
  kind: string;
  source: string;
  category: string;
  summary: { title: ConversationText; body: ConversationText | null; fields: Array<{ label: ConversationText; value: string }>; url: string | null };
  actions: ConversationActionDto[];
  answerableFrom: string[];
  /** The answer needs a step-up proof bound to `stepUpPurpose`. */
  freshProofRequired: boolean;
  stepUpPurpose: string | null;
  status: 'open' | 'answered' | 'expired' | 'cancelled' | string;
  expiresAt: string;
  answeredVia: string | null;
  answeredAt: string | null;
  answeredByMe: boolean;
}

/** The error codes of the routes (each has a label `conversation.ticket.error.<code>`). */
export const CONVERSATION_ERROR_CODES = ['INVALID_INPUT', 'NOT_FOUND', 'CHANNEL_NOT_ALLOWED', 'STEP_UP_REQUIRED', 'ALREADY_ANSWERED', 'CANCELLED', 'EXPIRED', 'ANSWER_REFUSED', 'IN_PROGRESS', 'INTERNAL'] as const;
export type ConversationErrorCode = (typeof CONVERSATION_ERROR_CODES)[number] | 'UNKNOWN';

/** An HTTP failure as `{ code, status, details }`: `UNKNOWN` when the server's code is not one of the module's. */
export interface ConversationApiError {
  code: ConversationErrorCode;
  status: number;
  details: Record<string, unknown> | null;
}
