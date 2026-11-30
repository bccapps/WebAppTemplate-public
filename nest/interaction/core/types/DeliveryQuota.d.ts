/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * Hourly external delivery counters (counted by the host, the one being decided included) and their caps.
 */
export type DeliveryQuota = {
    /**
     * The recipient's external deliveries in the last hour, of the same group (approvals, or info and security).
     */
    userCount: number;
    /**
     * Cap of `userCount`; absent = none.
     */
    userLimit?: number;
    /**
     * The whole app's external deliveries in the last hour.
     */
    appCount: number;
    /**
     * Cap of `appCount`; absent = none.
     */
    appLimit?: number;
    /**
     * Every external delivery of the recipient in the last hour (any category and priority).
     */
    userAllCount: number;
    /**
     * The absolute ceiling of `userAllCount` that holds even a `critical` notice (vx-public: 60).
     */
    criticalLimit: number;
};
