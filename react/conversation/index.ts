/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Public surface of the front module.

export { ConversationCoreUnavailableError, conversationCoreLoader, createLazyLoader } from './loadConversationCore';
export type { LazyLoader } from './loadConversationCore';
export { plugin } from './plugin';

// Questions (tickets routes): types, API, step-up flow, hooks, components.
export * from './types/conversationTypes';
export { conversationApi, toApiError } from './services/conversationApi';
export { fillParams, formatCountdown, renderText, secondsLeft } from './pure/text';
export { answerWithStepUp, stepUpRequestOf } from './pure/stepUp';
export type { AnswerFlowInput, ConversationStepUpHandler, StepUpRequest } from './pure/stepUp';
export { errorLabelKey, viewOf } from './pure/ticketView';
export type { TicketView } from './pure/ticketView';
export { conversationStepUpHandler, registerConversationStepUp, useHasConversationStepUp } from './hooks/stepUpRegistry';
export { TICKETS_TOPIC, useConversationOpenTickets, useConversationTicket } from './hooks/useConversationTicket';
export type { ConversationOpenTickets, ConversationTicketState } from './hooks/useConversationTicket';
export { ConversationQuestionModal } from './components/ConversationQuestionModal';
export type { ConversationQuestionModalProps } from './components/ConversationQuestionModal';
export { ConversationQuestionView } from './components/ConversationQuestionView';
export type { ConversationQuestionViewProps } from './components/ConversationQuestionView';
export { ConversationQuestionList, ConversationQuestionListView } from './components/ConversationQuestionList';
