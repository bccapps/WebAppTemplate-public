/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * How strongly a channel identity is tied to its participant, weakest first (the order is meaningful: a question
 * may require at least a level, plan §7).
 */
export type Assurance = "none" | "linked" | "verified" | "session" | "stepUp";
