/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { ConvNoticeEntity } from '../entities/ConvNoticeEntity';
import { ConvNotifyTargetEntity } from '../entities/ConvNotifyTargetEntity';
import { ConvUserPrefEntity } from '../entities/ConvUserPrefEntity';
import { ConvWebPushSubscriptionEntity } from '../entities/ConvWebPushSubscriptionEntity';

/** The tables of the notification lot (all new): the in-app box, the delivery preferences, the Web Push subscriptions, the e-mail / webhook targets. Part of `CONVERSATION_HOST_ENTITIES`. */
export const CONVERSATION_NOTIFY_ENTITIES = [ConvNoticeEntity, ConvUserPrefEntity, ConvWebPushSubscriptionEntity, ConvNotifyTargetEntity];
