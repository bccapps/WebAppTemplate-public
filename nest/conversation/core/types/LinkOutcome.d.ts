/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * The outcome of a link attempt.
 */
export type LinkOutcome = "linked" | "alreadyLinked" | "conflict" | "limit" | "expired" | "unknown";
