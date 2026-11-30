/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Public surface of the host and the administrators' panel (lot CX0), re-exported by `react/conversation/index.ts`.

export { ConversationHost } from './components/ConversationHost';
export { ConversationBrowserPrompt, ConversationBrowserPromptView } from './components/ConversationBrowserPrompt';
export type { ConversationBrowserPromptViewProps } from './components/ConversationBrowserPrompt';
export { ConversationInboxBadge } from './components/ConversationInboxBadge';
export { badgeText } from './pure/badge';
export type { ConversationInboxBadgeProps } from './components/ConversationInboxBadge';
export { browserSurface, disableThisBrowserPush, dismissBrowserPrompt, readBrowserPermission, requestBrowserPermission, useBrowserPermissionState } from './browser/browserNotifications';
export { decideInappDisplay, displayNotice, noticeTag, shouldPromptForPermission } from './pure/inappDisplay';
export type { BrowserPermission, NoticeSurface } from './pure/inappDisplay';
export { createConversationHostRules, firstOpenHandle } from './pure/hostRules';
export type { ConversationHostDeps, ConversationHostRules, HostEvent } from './pure/hostRules';
export { showConversationNotice, toastTextOf } from './pure/showNotice';
export type { ShowNoticeEnv } from './pure/showNotice';
export { createWebPushSessionTracker, webPushActionOnSessionChange } from './pure/webPushSession';
export type { SessionUserId } from './pure/webPushSession';
export { ConversationChannelsAdminPanel, adminStateKey } from '../admin/components/ConversationChannelsAdminPanel';
export { adminChannelsQuery, conversationAdminApi } from '../admin/services/adminApi';
export type { ConversationChannelAdminDto, ConversationChannelAdminFilter } from '../admin/types/adminTypes';
