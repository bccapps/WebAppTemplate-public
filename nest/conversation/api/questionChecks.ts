/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { util } from '../core/facade/cjs';
import type { Question } from '../core/types';
import { isProtocolRelativeAfterNormalising } from '../notify/notifyPlanner';
import { ConversationApiError } from './apiTypes';
import { QUESTION_KIND_PATTERN } from './ConversationAnswerBindings';
import { isQuestionSource } from './questionKeys';

/** Most accounts one question is asked of. */
export const ASK_MAX_RECIPIENTS = 20;
/** Longest life of a question (its `expiresAt` from now): one day. */
export const ASK_MAX_TTL_MS = 86_400_000;
const MAX_CORRELATION = 1024;

const validUser = (userId: unknown): userId is number => typeof userId === 'number' && Number.isSafeInteger(userId) && userId > 0;

/** The accounts of an `ask`: one id or a list, 1 to 20 distinct positive ids. Throws `INVALID_QUESTION` (`recipients`). */
export function recipientsOf(recipients: number | readonly number[]): number[] {
  const list = Array.isArray(recipients) ? recipients : [recipients];
  if (list.length === 0 || !list.every(validUser)) throw new ConversationApiError('INVALID_QUESTION', 'recipients');
  const distinct = [...new Set(list as number[])];
  if (distinct.length > ASK_MAX_RECIPIENTS) throw new ConversationApiError('INVALID_QUESTION', 'recipients');
  return distinct;
}

/**
 * The question as the core accepts it (`util validateQuestion`: 2 to 4 actions, texts within bounds, a relative link without a query, an expiry in the
 * future and at most `ASK_MAX_TTL_MS` away, `freshProof` consistent with `minAssurance`). The module checks first what names the conversation (source,
 * correlation id, kind), refuses a free-text question (`allowFreeText`: the questions of the API offer actions only, a gate judges an action) and a link
 * that normalises to a protocol-relative one (an open redirect from a click). Throws `INVALID_QUESTION` (`field`).
 */
export function checkedQuestion(question: Question, now: number): Question {
  if (typeof question !== 'object' || question === null) throw new ConversationApiError('INVALID_QUESTION', 'question');
  if (!isQuestionSource(question.source)) throw new ConversationApiError('INVALID_QUESTION', 'source');
  if (typeof question.correlationId !== 'string' || question.correlationId === '' || question.correlationId.length > MAX_CORRELATION) throw new ConversationApiError('INVALID_QUESTION', 'correlationId');
  if (typeof question.kind !== 'string' || !QUESTION_KIND_PATTERN.test(question.kind)) throw new ConversationApiError('INVALID_QUESTION', 'kind');
  if (question.allowFreeText !== undefined && question.allowFreeText !== false) throw new ConversationApiError('INVALID_QUESTION', 'allowFreeText');
  const url = question.summary?.url;
  if (typeof url === 'string' && isProtocolRelativeAfterNormalising(url)) throw new ConversationApiError('INVALID_QUESTION', 'url');
  try {
    const result = util({ fn: 'validateQuestion', question, now, maxTtlMs: ASK_MAX_TTL_MS });
    if (result.fn !== 'validateQuestion') throw new Error('validateQuestion answered another function');
    return result.question;
  } catch {
    throw new ConversationApiError('INVALID_QUESTION', 'question');
  }
}
