/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * The words that answer a confirmation in one language; a line answers when one of them opens it.
 */
export type ConfirmWords = {
    yes: Array<string>;
    no: Array<string>;
    /**
     * Abandon the whole action (« annule », « cancel »), not only refuse it.
     */
    cancel: Array<string>;
};
