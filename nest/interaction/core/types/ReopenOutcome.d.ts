/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * The result of reopening a ticket.
 */
export type ReopenOutcome = "reopened" | "alreadyOpen" | "notFound" | "answered" | "expired" | "noRecipient" | "busy";
