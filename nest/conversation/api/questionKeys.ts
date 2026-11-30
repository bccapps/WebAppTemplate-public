/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { createHash } from 'node:crypto';
import type { CoreConfig } from '../core/types';

// The keys of the questions `ConversationApi.ask` opens (lot CX0) — pure. One conversation per question, `q:<source>:<correlationId>`, because the
// kit's uniqueness of `(source, correlationId)` only holds INSIDE a conversation; its ticket is `q`. The public id of the ticket is the module's opaque
// handle (`encodeTicketHandle`). The same keys as AgentHub's own questions (lot C3), so a question of either is named alike.

/** The ticket of a question's conversation. */
export const QUESTION_TICKET_ID = 'q';
/** The notice type of a question's box entry (`conv_notice.notice_type`): the in-app box lists the question itself instead. */
export const QUESTION_NOTICE_TYPE = 'conversation.question';
/** The source of a question: a module name of the app (`mcp-access`, `tradekong.alerts`). */
export const QUESTION_SOURCE_PATTERN = /^[a-z][a-z0-9_.-]{0,31}$/;

/** Above this length the correlation id is hashed (a conversation id stops at 256 characters). */
const MAX_PLAIN_CORRELATION = 200;

export const isQuestionSource = (value: unknown): value is string => typeof value === 'string' && QUESTION_SOURCE_PATTERN.test(value);

/** The conversation of the question `(source, correlationId)`; `null` for a source outside the pattern or an empty correlation id. */
export function questionConversationId(source: string, correlationId: string): string | null {
  if (!isQuestionSource(source) || typeof correlationId !== 'string' || correlationId === '') return null;
  const key = correlationId.length > MAX_PLAIN_CORRELATION ? `h:${createHash('sha256').update(correlationId, 'utf8').digest('hex')}` : correlationId;
  return `q:${source}:${key}`;
}

/** The source of a question's conversation, `null` when the id is not one. */
export function sourceOfQuestionConversation(conversationId: string): string | null {
  const match = /^q:([a-z][a-z0-9_.-]{0,31}):./.exec(conversationId);
  return match === null ? null : match[1];
}

/** The conversation of one question: its recipients as human participants, named by their participant id only (no personal data in the core). */
export function questionConfig(conversationId: string, participants: readonly string[]): CoreConfig {
  return {
    conversation: {
      id: conversationId,
      kind: 'ticket',
      participants: participants.map((id) => ({ id, kind: 'human', names: [id], aliases: [], roles: [] })),
      policy: { agentsReply: false, receiptsVisible: false, write: { type: 'participants' } },
    },
  };
}

/** The dedup key of a question's box entry: a hash of its handle (a handle can be longer than a notice's key), with the reason when it is not the opening. */
export function questionNoticeKey(handle: string, reason: string, now: number): string {
  const base = `q:${createHash('sha256').update(handle, 'utf8').digest('hex').slice(0, 32)}`;
  return reason === 'opened' ? base : `${base}:${reason}:${now}`;
}
