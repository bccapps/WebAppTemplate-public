/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Shapes exchanged with the `tickets` and `channels` routes of `nest/conversation` (README, « Endpoints exposés »). Mirrors the back DTOs; no logic here.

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
/** The error codes of the `channels` routes (each has a label `conversation.channels.error.<code>`). */
export const CONVERSATION_CHANNEL_ERROR_CODES = ['INVALID_INPUT', 'NOT_FOUND', 'CHANNEL_UNAVAILABLE', 'INTERNAL'] as const;
export type ConversationErrorCode = (typeof CONVERSATION_ERROR_CODES)[number] | (typeof CONVERSATION_CHANNEL_ERROR_CODES)[number] | 'UNKNOWN';

/** An HTTP failure as `{ code, status, details }`: `UNKNOWN` when the server's code is not one of the module's. */
export interface ConversationApiError {
  code: ConversationErrorCode;
  status: number;
  details: Record<string, unknown> | null;
}

/** A bot of a channel the person may use (`GET /me/channels`): the operator's, or the person's own. Never a token, never a chat id. */
export interface ConversationChannelBotDto {
  /** The bot's public id (a connector instance). */
  instance: string;
  scope: 'operator' | 'personal';
  /** `@username` without the `@`, when known; a Slack workspace's name (lot C9.2). */
  username: string | null;
  /** The public address to write to (an inbound mailbox, lot C9.1); absent for the other channels. */
  address?: string | null;
}

/** One of the person's linked accounts on a channel (`GET /me/channels`): its label (`@pseudo`) only, never the account's id. */
export interface ConversationChannelLinkDto {
  id: string;
  instance: string;
  label: string | null;
  /** Host ms. */
  createdAt: number;
}

/** A channel of the person (`GET /api/v1/conversation/me/channels`). */
export interface ConversationChannelDto {
  channel: string;
  available: boolean;
  bots: ConversationChannelBotDto[];
  links: ConversationChannelLinkDto[];
}

/** `POST /me/channels/telegram/link-code`: the one-time code (shown ONCE), its expiry and the bot it is for. */
export interface ConversationLinkCodeDto {
  code: string;
  /** Host ms. */
  expiresAt: number;
  instance: string;
  username: string | null;
  /** The public address to send the code to (an inbound mailbox, lot C9.1). */
  address?: string | null;
}
