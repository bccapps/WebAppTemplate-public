/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * One message a recalled memory comes from (contract 1.15.0). The memory is shown only if EVERY source is showable
 * to the participant: the core re-checks that against the request's exclusions and window.
 */
export type RecallSource = {
    /**
     * Id of the message the memory comes from.
     */
    messageId: string;
    /**
     * Participant id of the author of that message (an author that left is named by `labels`).
     */
    author: string;
    /**
     * Id of the message this one answers, when the host knows it.
     */
    replyTo?: string;
    /**
     * `exchange` only: the text of the line (an excerpt the host bounded). Absent for a `summary` or a `fact`.
     */
    text?: string;
};
