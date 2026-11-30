/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * The decision for one channel of a plan.
 */
export type DeliveryPlanEntry = {
    "type": "send";
    kind: string;
} | {
    "type": "skip";
    kind: string;
    code: string;
};
