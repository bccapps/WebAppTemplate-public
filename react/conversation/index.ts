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
export { createConversationPlugin, plugin } from './plugin';
export type { ConversationPluginOptions, ConversationVisibility } from './plugin';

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

// Channels (channels routes): the person's Telegram bots and links, the one-time link code.
export { botNameOf, botScopeKey, channelErrorLabelKey, codeUsable, formatSeconds, linkRowsOf, secondsUntil, startCommandOf, telegramChannelOf, telegramDeepLink } from './pure/channelsView';
export type { LinkRow } from './pure/channelsView';
export { ConversationTelegramLinksView } from './components/ConversationTelegramLinksView';
export type { ConversationTelegramLinksViewProps, IssuedTelegramCode } from './components/ConversationTelegramLinksView';
export { ConversationTelegramLinks } from './components/ConversationTelegramLinks';
export type { ConversationTelegramLinksProps } from './components/ConversationTelegramLinks';
// Lots C9.1, C9.2: a channel linked by code (Slack, e-mail replies): the generic card body.
export { channelLabelKey, channelOf, linkMessageOf } from './pure/channelsView';
export { ConversationChannelLinksView } from './components/ConversationChannelLinksView';
export type { ConversationChannelLinksViewProps, IssuedChannelCode } from './components/ConversationChannelLinksView';
export { ConversationChannelLinks } from './components/ConversationChannelLinks';
export type { ConversationChannelLinksProps } from './components/ConversationChannelLinks';

// Notifications (notify routes): preferences, Web Push, the in-app box, the service worker's handlers.
export * from './notify';

// Host, browser prompt, inbox badge and the administrators' channel panel (lot CX0).
export * from './host';
