/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

/** The `ConversationDeliveryHost` of the notification registry (same reservation rules as the module's, target from `NotifyTargetResolver`). */
export const NOTIFY_DELIVERY_HOST = Symbol('NOTIFY_DELIVERY_HOST');
/** The planner of the notifier (default: the core's `planDelivery`). */
export const NOTIFY_PLANNER = Symbol('NOTIFY_PLANNER');
