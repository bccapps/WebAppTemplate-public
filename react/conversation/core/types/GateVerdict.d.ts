/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * What the gate's check said of an answer (no effect yet).
 */
export type GateVerdict = {
    "type": "allow";
} | {
    "type": "refuse";
    code: string;
};
