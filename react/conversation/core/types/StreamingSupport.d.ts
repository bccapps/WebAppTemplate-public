/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * How a streamed answer reaches the surface.
 */
export type StreamingSupport = {
    "type": "none";
} | {
    "type": "edit";
    throttleMs: number;
} | {
    "type": "native";
};
