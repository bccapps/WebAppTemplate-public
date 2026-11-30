/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { DeliveryStatus } from "./DeliveryStatus";
import type { FailureClass } from "./FailureClass";
/**
 * The outcome of executing a plan on a channel (a connector's `execute`, the `Deliver` port's response).
 */
export type DeliveryResult = {
    status: DeliveryStatus;
    /**
     * Code of the channel or of the plan (`RATE_LIMITED`, `QUIET_HOURS`, `HTTP_400`), matching
     * `^[A-Za-z0-9_.:-]{1,64}$` (refused by D1 otherwise), never a free message nor a token.
     */
    code?: string;
    /**
     * Present when `status` is `failed`.
     */
    failure?: FailureClass;
    /**
     * The wait the channel asked for, ms.
     */
    retryAfterMs?: number;
};
