/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * State of one delivery on one channel (vx-public `DeliveryStatus`).
 */
export type DeliveryStatus = "queued" | "sent" | "failed" | "skipped" | "duplicate";
