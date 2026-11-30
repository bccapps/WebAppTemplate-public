/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * `Embed` response: the vector and the model that made it (thresholds are per model).
 */
export type EmbedResponse = {
    requestId: number;
    model: string;
    /**
     * Non-finite values (`NaN`, infinities) are refused at parse (JSON has no such number): the host sends
     * finite floats.
     */
    vector: Array<number>;
};
