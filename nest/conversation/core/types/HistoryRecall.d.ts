/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { RecallBudget } from "./RecallBudget";
import type { RecallItem } from "./RecallItem";
/**
 * The memories the host recalled for one participant, most relevant first (contract 1.15.0, `docs/history.md` §2quater).
 */
export type HistoryRecall = {
    items: Array<RecallItem>;
    budget: RecallBudget;
};
