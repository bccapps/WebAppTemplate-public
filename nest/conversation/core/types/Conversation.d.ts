/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ConversationPolicy } from "./ConversationPolicy";
import type { Participant } from "./Participant";
/**
 * A conversation: one engine instance (plan §4).
 */
export type Conversation = {
    id: string;
    /**
     * Kind of the app (`direct`, `group`, `post`, `companion`…).
     */
    kind: string;
    participants: Array<Participant>;
    policy: ConversationPolicy;
};
