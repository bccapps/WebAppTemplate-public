/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The server API of an app's code (lot CX0), re-exported by the module's `index.ts`.

export { ConversationApi, NOTIFY_ADMINS_MAX, reportOf } from './ConversationApi';
export { ConversationApiHandlers, HANDOVER_FAILED, NO_ACTION, NO_HANDLER, NOT_AN_ACCOUNT, UNKNOWN_TICKET, parseStoredTicket, refusalCodeOf } from './ConversationApiHandlers';
export { ConversationAnswerBindings, QUESTION_KIND_PATTERN } from './ConversationAnswerBindings';
export type { AnswerBinding } from './ConversationAnswerBindings';
export { ConversationQuestionNotices, QUESTION_NOTICE_KEYS, defaultQuestionNotice } from './ConversationQuestionNotices';
export { ConversationApiError } from './apiTypes';
export type {
  ConversationAnswerGate,
  ConversationAnswerHandler,
  ConversationAnswerOptions,
  ConversationAnswerOutcome,
  ConversationApiErrorCode,
  ConversationAskedTicket,
  ConversationNotifyReport,
  ConversationPendingAnswer,
  QuestionNoticeReason,
} from './apiTypes';
export { ASK_MAX_RECIPIENTS, ASK_MAX_TTL_MS, checkedQuestion, recipientsOf } from './questionChecks';
export { QUESTION_NOTICE_TYPE, QUESTION_SOURCE_PATTERN, QUESTION_TICKET_ID, isQuestionSource, questionConfig, questionConversationId, sourceOfQuestionConversation } from './questionKeys';
// The secret masker of the connector framework (the parity of the core's `util maskSecrets`): what an app runs on a text before it leaves the app.
export { SECRET_MASK, maskKnownSecrets } from '../core/connectors/core/cjs';
