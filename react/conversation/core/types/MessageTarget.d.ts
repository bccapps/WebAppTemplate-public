/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * The message an edit or a deletion is about, as the host's store knows it (the core keeps no history: the
 * author and the writing time let it apply the edit window and the author rule).
 */
export type MessageTarget = {
    messageId: string;
    /**
     * Participant id of its author.
     */
    author: string;
    /**
     * When it was written, host ms.
     */
    at: number;
};
