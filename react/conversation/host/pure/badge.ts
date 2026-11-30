/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

/** The count an inbox badge shows: open questions plus unread notices, `99+` above 99, nothing at 0. Pure. */
export function badgeText(openQuestions: number, unread: number): string | null {
  const total = Math.max(0, openQuestions) + Math.max(0, unread);
  return total === 0 ? null : total > 99 ? '99+' : String(total);
}
