/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * Category of a notice; `approval` and `security` are never silenced (delivery rules, §3.12).
 */
export type NoticeCategory = "security" | "approval" | "info";
