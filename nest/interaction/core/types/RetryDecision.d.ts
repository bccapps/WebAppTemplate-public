/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * Whether to try a failed delivery again.
 */
export type RetryDecision = {
    "type": "retry";
    afterMs: number;
} | {
    "type": "giveUp";
};
