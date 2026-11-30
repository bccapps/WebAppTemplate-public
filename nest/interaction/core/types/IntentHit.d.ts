/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { IntentScope } from "./IntentScope";
/**
 * The best centroid for a vector. `score` and `margin` are rounded to basis points for the host; `certain` is
 * decided on the exact `f32` values before rounding.
 */
export type IntentHit = {
    id: string;
    scope: IntentScope;
    score: number;
    /**
     * Score minus the runner-up's (the score itself when there is no runner-up).
     */
    margin: number;
    certain: boolean;
};
