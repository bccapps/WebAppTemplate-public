/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * Status of a ticket: `open → answered | expired | cancelled`; a cancelled ticket never answered may be reopened.
 */
export type TicketStatus = "open" | "answered" | "expired" | "cancelled";
