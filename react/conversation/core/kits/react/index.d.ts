/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
export { KitProvider } from './KitProvider.js';
export type { KitProviderProps } from './KitProvider.js';
export { ConversationThread } from './components/ConversationThread.js';
export type { ConversationThreadProps } from './components/ConversationThread.js';
export { MessageBubble } from './components/MessageBubble.js';
export type { MessageBubbleProps } from './components/MessageBubble.js';
export { ActionCard } from './components/ActionCard.js';
export type { ActionCardProps } from './components/ActionCard.js';
export { ChoiceChips } from './components/ChoiceChips.js';
export type { ChoiceChipsProps, IntentChipsProps } from './components/ChoiceChips.js';
export { QuestionCard } from './components/QuestionCard.js';
export type { QuestionCardProps } from './components/QuestionCard.js';
export { NoticeView } from './components/NoticeView.js';
export type { NoticeViewProps } from './components/NoticeView.js';
export { Composer } from './components/Composer.js';
export type { ComposerProps, ComposerShortcut } from './components/Composer.js';
export { ActivityIndicator } from './components/ActivityIndicator.js';
export type { ActivityIndicatorProps } from './components/ActivityIndicator.js';
export { DefaultFrame } from './components/DefaultFrame.js';
export { Foldable } from './components/Foldable.js';
export type { FoldableProps } from './components/Foldable.js';
export type { DayOptions, FoldOptions, GroupOptions } from './thread/layout.js';
export type { FollowOptions } from './thread/useFollow.js';
export { ThreadContext, findName, participantName, useKit, useThread } from './context.js';
export type { BubbleSlotProps, BubbleSlots, ThreadContextValue } from './context.js';
export { useEmit } from './hooks.js';
export { toneOf } from './tone.js';
export type { BubbleTone } from './tone.js';
export { decorateRun } from './decorate.js';
export type { DecoratedRun, DecorationElement, TextDecoration, TextDecorator, TextRunContext } from './decorate.js';
export { createMemoryDrafts } from './drafts.js';
export { useRenderPlan } from './useRenderPlan.js';
export type { RenderPlanState } from './useRenderPlan.js';
export { createSceneSkin, resolveSkin, sceneSkin, webSkin } from './skins.js';
export type { SceneSkinOptions } from './skins.js';
export type { ButtonKind, ButtonProps, Primitives, SkinSpec } from './skinTypes.js';
export type { CardSlotProps, KitSlots } from './context.js';
export { createTranslate, catalogueIds } from './i18n.js';
export { systemClock } from './systemClock.js';
export { CORE_SCHEMA_MIN, CORE_SCHEMA_RANGE, KIT_CONTRACT, KitSchemaRefused, URGENT_SECONDS, assertSchemaAccepted, schemaAccepted } from './contractMeta.js';
export type { Answerable, AttachmentsPort, ClockPort, ComposerDraft, ComposerSuggestion, DraftsPort, FilesPort, DispatchResult, FrameProps, FramePort, I18nPort, KitOutput, KitPorts, MentionContext, MentionSuggestion, MentionsPort, MessageActions, MessageItem, NoticeItem, PickedAttachment, ProjectResult, SendState, SkinId, SuggestionsContext, SuggestionsPort, ThemePort, ThreadItem, TicketItem, TraceFields, } from './types.js';
