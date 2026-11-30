/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { PortErrorCode } from "./PortErrorCode";
import type { PortName } from "./PortName";
/**
 * A port request that failed: an event, never an exception.
 */
export type PortFailure = {
    requestId: number;
    port: PortName;
    code: PortErrorCode;
};
