/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { DeliveryRouting } from "./DeliveryRouting";
import type { QuietHours } from "./QuietHours";
/**
 * The recipient's delivery preferences (vx-public `PlanPrefs`, the time zone resolved by the host).
 */
export type DeliveryPrefs = {
    quietHours?: QuietHours;
    /**
     * A `critical` `info` notice passes the quiet hours.
     */
    criticalBypass: boolean;
    routing?: DeliveryRouting;
};
