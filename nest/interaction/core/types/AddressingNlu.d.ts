/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * The host's NLU addressing pair for one line (vx-voice-engine `addressing`): the cosine of the line's vector to
 * the `addressed` and `notAddressed` centroids of its model, `f32` in -1 to 1 (the host clamps rounding noise; the
 * engine accepts up to 1.0001 in absolute value). `f32` like the vectors, so the host passes the number its model
 * computed; the core compares it exactly with the thresholds (`NluThresholds`, basis points).
 */
export type AddressingNlu = {
    addressed: number;
    notAddressed: number;
};
