/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * Thresholds of the host's NLU addressing pair, in basis points of a cosine (vx-voice-engine
 * `AddressingThresholds`): a line is judged not addressed when the `notAddressed` score is at least `score` and
 * leads `addressed` by at least the margin (`invitedMargin` inside the invited window). Each is converted to `f32`
 * by `bp as f32 / 10000.0` and compared exactly with the `f32` scores.
 */
export type NluThresholds = {
    score: number;
    margin: number;
    invitedMargin: number;
};
