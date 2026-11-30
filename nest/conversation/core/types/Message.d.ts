/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { MessagePart } from "./MessagePart";
import type { MessagePriority } from "./MessagePriority";
import type { MessageRef } from "./MessageRef";
import type { Provenance } from "./Provenance";
/**
 * A message. The host stores messages; the core reads them (projection, history) and never keeps the history.
 */
export type Message = {
    id: string;
    conversationId: string;
    /**
     * Participant id of the author.
     */
    author: string;
    /**
     * When it was written, host ms.
     */
    at: number;
    parts: Array<MessagePart>;
    /**
     * Id of the message it answers.
     */
    replyTo?: string;
    threadId?: string;
    /**
     * Intent id of the app's registry.
     */
    intent?: string;
    refs: Array<MessageRef>;
    provenance: Provenance;
    priority: MessagePriority;
    /**
     * Participant ids allowed to see it; absent = every participant.
     */
    visibleTo?: Array<string>;
    /**
     * The sender's idempotency nonce.
     */
    clientNonce?: string;
    editedAt?: number;
    deletedAt?: number;
};
