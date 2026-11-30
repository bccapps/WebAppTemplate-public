/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * What the host leaves out of one participant's history.
 */
export type HistoryExclusions = {
    /**
     * Message ids left out: excluded from the context by the app, or forgotten for this participant (a targeted
     * forgetting).
     */
    messages: Array<string>;
    /**
     * Participant ids whose messages are all left out (a forgotten participant, plan §7).
     */
    authors: Array<string>;
};
