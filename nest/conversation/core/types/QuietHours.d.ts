/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * A quiet window, `HH:MM` to `HH:MM` in the recipient's time zone (a night window such as 22:00-07:00 is allowed).
 */
export type QuietHours = {
    start: string;
    end: string;
};
