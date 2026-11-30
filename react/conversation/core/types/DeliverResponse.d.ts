/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { DeliveryResult } from "./DeliveryResult";
/**
 * `Deliver` response.
 */
export type DeliverResponse = {
    requestId: number;
    result: DeliveryResult;
};
