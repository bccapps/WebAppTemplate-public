/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * How much a message is trusted, from the channel it came through (plan §7: handed to the agent by the host).
 * Order, most trusted first: `owner`, `member`, `linked`, `untrusted`.
 */
export type Trust = "owner" | "member" | "linked" | "untrusted";
