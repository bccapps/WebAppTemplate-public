/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * Thresholds of one embedding model, basis points: a best centroid is certain when its score is at least
 * `minScore` and it leads the runner-up by at least `minMargin`.
 */
export type ModelThresholds = {
    minScore: number;
    minMargin: number;
};
