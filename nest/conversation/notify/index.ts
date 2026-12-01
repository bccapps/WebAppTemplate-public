/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Public surface of the notification lot (re-exported by `conversation/index.ts`).

export { ConvNoticeEntity } from '../entities/ConvNoticeEntity';
export { ConvNotifyTargetEntity } from '../entities/ConvNotifyTargetEntity';
export { ConvUserPrefEntity } from '../entities/ConvUserPrefEntity';
export { ConvWebPushSubscriptionEntity } from '../entities/ConvWebPushSubscriptionEntity';
export { CONVERSATION_NOTIFY_ENTITIES } from './notifyEntities';
export { CONVERSATION_NOTIFY_EXPORTS, conversationNotifyControllers, conversationNotifyProviders } from './notifyProviders';
export { CONVERSATION_NOTIFY_EMAIL_SENDER, CONVERSATION_NOTIFY_OPTIONS, CONVERSATION_VAPID_KEYS, StaticVapidKeys, operatorVapidContact, resolveNotifyOptions } from './notifyOptions';
export type {
  ConversationNotifyEmailOptions,
  ConversationNotifyEmailSender,
  ConversationNotifyOptions,
  ConversationNotifyQuotaOptions,
  ConversationNotifyRoutesOptions,
  ConversationNotifyWebhookOptions,
  ConversationNotifyWebPushOptions,
  ConversationVapidKeySource,
  ResolvedNotifyOptions,
  VapidKeyCoordinates,
} from './notifyOptions';
export { ConversationNotifyError, NOTIFY_ERROR_CODES } from './notifyErrors';
export type { NotifyErrorCode } from './notifyErrors';
export { NEVER_MUTED_CATEGORIES, NOTIFY_CHANNELS, NOTIFY_DEFAULTS, WEBHOOK_INSTANCES, localMinuteOf } from './notifyConstants';
export type { NotifyChannel } from './notifyConstants';
export { corePlanner, enforceNeverMuted, groupCategories, renderNotice } from './notifyPlanner';
export type { NoticePlanner, PlanInput } from './notifyPlanner';
export { ConversationNotifier, NOTIFY_MAX_RECIPIENTS, deliveryKeyOf } from './ConversationNotifier';
export type { ExternalOutcome, NotifyCallOptions, NotifyRecipientResult } from './ConversationNotifier';
export { CONVERSATION_NOTICES_TOPIC, ConversationNoticeInbox, READ_MANY_MAX } from './ConversationNoticeInbox';
export type { ExternalCounts } from './ConversationNoticeInbox';
export { ConversationNotifyPrefs, DEFAULT_USER_PREFS } from './ConversationNotifyPrefs';
export type { UserPrefsImport, UserPrefsImportCounts, UserPrefsPatch, UserPrefsState } from './ConversationNotifyPrefs';
export { ConversationWebPush } from './ConversationWebPush';
export type { WebPushImport, WebPushImportCounts, WebPushSubscribeInput, WebPushSubscriptionView } from './ConversationWebPush';
export { ConversationNotifyTargets, normalizeEmailAddress } from './ConversationNotifyTargets';
export type { NotifyTarget, NotifyTargetImport, NotifyTargetImportCounts } from './ConversationNotifyTargets';
export { ConversationNotifyChannels } from './ConversationNotifyChannels';
export type { ChannelState } from './ConversationNotifyChannels';
export { ConversationNotifyMigration } from './ConversationNotifyMigration';
export { ConversationNotifyErasure, CONVERSATION_NOTIFY_PURGE_COLUMN_RULES } from './ConversationNotifyErasure';
export { ConversationNotifyMaintenance } from './ConversationNotifyMaintenance';
export { NotifyConnectors } from './NotifyConnectors';
export type { ConversationInboxDto, ConversationNoticeDto, ConversationNoticeListDto, ConversationNotifyChannelDto, ConversationNotifyPrefsDto, ConversationWebPushDto } from './notifyDtos';
export { DEFAULT_INAPP_DISPLAY, INAPP_DISPLAYS, isInappDisplay, parseRouting } from './prefsFields';
export type { InappDisplay } from './prefsFields';
