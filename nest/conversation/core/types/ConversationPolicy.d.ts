/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { WritePolicy } from "./WritePolicy";
/**
 * The rules of a conversation.
 */
export type ConversationPolicy = {
    write: WritePolicy;
    /**
     * Whether agents answer the lines of this conversation.
     */
    agentsReply: boolean;
    /**
     * How long after sending a message may be edited, ms; absent = never.
     */
    editWindowMs?: number;
    /**
     * Whether read receipts are shown to the other participants.
     */
    receiptsVisible: boolean;
};
