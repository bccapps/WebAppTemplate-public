/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * The caps of the link rules (values of the host's configuration).
 */
export type LinkPolicy = {
    /**
     * Lifetime of a one-time code, ms.
     */
    codeTtlMs: number;
    /**
     * Pending codes kept per (channel, participant); the oldest fall beyond it.
     */
    maxPending: number;
    /**
     * Linked identities per (channel, participant).
     */
    maxLinks: number;
};
