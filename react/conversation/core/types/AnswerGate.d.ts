/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * The app's answer gate for a question's kind: answers are checked, then applied under a claim.
 */
export type AnswerGate = {
    /**
     * Bound of the gate's `apply`, ms (the claim outlives it by a margin of lot E2).
     */
    timeoutMs: number;
};
