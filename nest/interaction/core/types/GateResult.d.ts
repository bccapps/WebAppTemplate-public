/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * What the gate's `apply` did.
 */
export type GateResult = {
    "type": "applied";
} | {
    "type": "refused";
    code: string;
} | {
    "type": "uncertain";
};
