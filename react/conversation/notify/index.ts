/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Public surface of the notification screens (merged into `react/conversation/index.ts` by the lot that lands it).

export * from './types/notifyTypes';
export { conversationNotifyApi, toNotifyError } from './services/notifyApi';
export { channelLabelKey, channelStateKey, channelToggleable, formDefaultsOf, formatWhen, noticeHref, noticeToneClass, notifyErrorLabelKey, prefsPatchOf } from './pure/notifyView';
export type { PrefsFormResult } from './pure/notifyView';
export { pushSupportOf, subscriptionBodyOf, urlBase64ToUint8Array, webPushStateOf } from './pure/pushSubscription';
export type { PushSupport, WebPushUiState } from './pure/pushSubscription';
export { clickTargetOf, installConversationPushHandlers, pushPayloadOf } from './pure/pushHandlers';
export type { PushPayload, PushScope } from './pure/pushHandlers';
export { useConversationNotifyPrefs } from './hooks/useConversationNotifyPrefs';
export type { ConversationNotifyPrefsState } from './hooks/useConversationNotifyPrefs';
export { useWebPushSubscription } from './hooks/useWebPushSubscription';
export type { WebPushSubscriptionState } from './hooks/useWebPushSubscription';
export { NOTICES_TOPIC, useConversationNotices } from './hooks/useConversationNotices';
export type { ConversationNoticesState } from './hooks/useConversationNotices';
export { ConversationNotifyPrefs } from './components/ConversationNotifyPrefs';
export type { ConversationNotifyPrefsProps } from './components/ConversationNotifyPrefs';
export { ConversationNotifyPrefsView } from './components/ConversationNotifyPrefsView';
export type { ConversationNotifyPrefsViewProps } from './components/ConversationNotifyPrefsView';
export { ConversationWebPush } from './components/ConversationWebPush';
export type { ConversationWebPushProps } from './components/ConversationWebPush';
export { ConversationWebPushView } from './components/ConversationWebPushView';
export type { ConversationWebPushViewProps } from './components/ConversationWebPushView';
export { ConversationNotices } from './components/ConversationNotices';
export type { ConversationNoticesProps } from './components/ConversationNotices';
export { ConversationNoticesView } from './components/ConversationNoticesView';
export type { ConversationNoticesViewProps } from './components/ConversationNoticesView';
