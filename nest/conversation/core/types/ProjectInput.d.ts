/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { Message } from "./Message";
import type { Notice } from "./Notice";
import type { Question } from "./Question";
import type { Ticket } from "./Ticket";
/**
 * What `project` is asked to project.
 */
export type ProjectInput = {
    "type": "message";
    message: Message;
} | {
    "type": "notice";
    notice: Notice;
} | {
    "type": "question";
    question: Question;
} | {
    "type": "ticket";
    ticket: Ticket;
};
