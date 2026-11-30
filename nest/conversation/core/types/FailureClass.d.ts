/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * What kind of failure a failed delivery is, which decides its retry (D1).
 */
export type FailureClass = "transient" | "rateLimited" | "permanent" | "unauthorized";
