/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * The engine state addressing reads, given explicitly to the stateless `util address` (the engine passes its own).
 */
export type AddressContext = {
    /**
     * Participant id of the sender's sticky interlocutor, still within `stickyIdleMs`.
     */
    sticky?: string;
    /**
     * Participant id the sender's interface is focused on.
     */
    focus?: string;
    /**
     * Participant id whose invited window is open.
     */
    invited?: string;
    /**
     * Author of the message the line replies to.
     */
    replyToAuthor?: string;
};
