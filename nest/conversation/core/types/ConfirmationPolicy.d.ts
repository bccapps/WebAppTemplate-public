/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ConfirmWords } from "./ConfirmWords";
/**
 * Written confirmations (`CoreConfig.confirmations`).
 */
export type ConfirmationPolicy = {
    /**
     * Language → its words (a key `^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$`, enforced with the other bounds).
     */
    lexicon: {
        [key in string]?: ConfirmWords;
    };
    /**
     * A line answers only when it has at most this many words (« non surtout pas »); absent = 5
     * (vx-voice-engine `lexicon_answer`).
     */
    maxWords?: number;
};
