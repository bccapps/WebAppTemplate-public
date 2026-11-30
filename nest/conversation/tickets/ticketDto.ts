/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import type { Ticket } from '../core/kits/nest';
import type { Text } from '../core/types';
import { stepUpPurposeOf } from '../ports';
import { encodeTicketHandle } from './ticketHandle';

/** The channel the routes answer through. */
export const INAPP_CHANNEL = 'inapp';

/** The live topic (`EventStreamService`, user audience) the front's question modal listens to: `{ type: 'ticket.closed', id }`. */
export const CONVERSATION_TICKETS_TOPIC = 'conversation.tickets';

/** A ticket as its recipient sees it. `allowedHere`: the in-app channel may answer it. Texts are the core's (`{ key, params? } | { raw }`). */
export interface ConversationTicketDto {
  /** The ticket's opaque HANDLE (`<base64url(conversationId)>.<base64url(ticketId)>`): the id of every route, live event and front call. */
  id: string;
  kind: string;
  source: string;
  category: string;
  summary: { title: Text; body: Text | null; fields: Array<{ label: Text; value: string }>; url: string | null };
  actions: Array<{ id: string; label: Text; style: string; allowedHere: boolean }>;
  answerableFrom: string[];
  /** The answer needs a step-up proof bound to `stepUpPurpose`. */
  freshProofRequired: boolean;
  stepUpPurpose: string | null;
  status: string;
  expiresAt: string;
  answeredVia: string | null;
  answeredAt: string | null;
  answeredByMe: boolean;
}

const iso = (ms: number): string => new Date(ms).toISOString();

/** A ticket of `conversationId` for one of its recipients (`participantId` is the viewer's). */
export function toTicketDto(ticket: Ticket, participantId: string, conversationId: string): ConversationTicketDto {
  const { question } = ticket;
  const answerableFrom = question.answerableFrom ?? [INAPP_CHANNEL];
  const allowedHere = answerableFrom.includes(INAPP_CHANNEL);
  const freshProof = question.freshProof === true;
  return {
    id: encodeTicketHandle({ conversationId, ticketId: ticket.id }),
    kind: question.kind,
    source: question.source,
    category: question.category,
    summary: { title: question.summary.title, body: question.summary.body ?? null, fields: question.summary.fields, url: question.summary.url ?? null },
    actions: question.actions.map((action) => ({ id: action.id, label: action.label, style: action.style, allowedHere })),
    answerableFrom,
    freshProofRequired: freshProof,
    stepUpPurpose: freshProof ? stepUpPurposeOf(conversationId, ticket.id) : null,
    status: ticket.status,
    expiresAt: iso(ticket.expiresAt),
    answeredVia: ticket.answer?.via ?? null,
    answeredAt: ticket.answer ? iso(ticket.answer.at) : null,
    answeredByMe: ticket.answer !== undefined && ticket.answer.answeredBy === participantId,
  };
}
