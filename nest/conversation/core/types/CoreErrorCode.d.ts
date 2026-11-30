/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * Error codes; the wire form is `SCREAMING_SNAKE_CASE`. A new code is a compatible addition (minor version): a
 * facade maps a code it does not know to `INTERNAL`, keeping the message.
 */
export type CoreErrorCode = "INVALID_JSON" | "INVALID_REQUEST" | "INVALID_EVENT" | "CLOCK_REGRESSION" | "SNAPSHOT_INCOMPATIBLE" | "NOT_IMPLEMENTED" | "INTERNAL";
