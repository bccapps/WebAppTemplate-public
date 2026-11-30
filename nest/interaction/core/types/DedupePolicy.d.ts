/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * The memory of seen updates (lot E3), bounded so that the snapshot is.
 */
export type DedupePolicy = {
    /**
     * An update ref is remembered this long, ms.
     */
    windowMs: number;
    /**
     * At most this many refs are remembered (the oldest fall first).
     */
    max: number;
};
