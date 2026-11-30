/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { Addressing } from "./Addressing";
import type { AnswerMatch } from "./AnswerMatch";
import type { CommandInvocation } from "./CommandInvocation";
import type { ConfirmAnswer } from "./ConfirmAnswer";
import type { MessagePart } from "./MessagePart";
import type { Provenance } from "./Provenance";
import type { RejectReason } from "./RejectReason";
import type { TicketAnswer } from "./TicketAnswer";
/**
 * What the core made of an input (E3), or of a turn of inputs (E4). Exactly one per input: a turn lists the
 * inputs it gathers in `updateRefs`.
 */
export type Resolution = {
    "type": "utterance";
    updateRefs: Array<string>;
    /**
     * Participant id of the author.
     */
    author: string;
    /**
     * The time of the turn's last line, host ms (the message's `at`): the input's own time for a single line,
     * the last line's for a burst (lot E4).
     */
    at: number;
    parts: Array<MessagePart>;
    provenance: Provenance;
    /**
     * The probable addressees, most probable first: the participant ids of `addressing.to`, in its order. Empty
     * = nobody in particular (and always empty while no `CoreConfig.addressing` is set). The app decides who
     * answers (§3.8).
     */
    to: Array<string>;
    replyTo?: string;
    threadId?: string;
    /**
     * Intent id of the app's registry (§3.10): the chip that sent the line (`text.intent`).
     */
    intent?: string;
    /**
     * Why `to` holds who it holds (§3.8); present when `CoreConfig.addressing` is set.
     */
    addressing?: Addressing;
} | {
    "type": "answer";
    updateRef: string;
    ticketId: string;
    answer: TicketAnswer;
    matchedBy: AnswerMatch;
} | {
    "type": "command";
    updateRef: string;
    author: string;
    name: string;
    args: Array<string>;
    provenance: Provenance;
    invocation?: CommandInvocation;
} | {
    "type": "interrupt";
    updateRef: string;
    /**
     * Participant id of who interrupted.
     */
    by: string;
    /**
     * Participant id of the agent interrupted.
     */
    target: string;
} | {
    "type": "edit";
    updateRef: string;
    messageId: string;
    by: string;
    text: string;
} | {
    "type": "delete";
    updateRef: string;
    messageId: string;
    by: string;
} | {
    "type": "read";
    updateRef: string;
    messageId: string;
    by: string;
} | {
    "type": "typing";
    updateRef: string;
    by: string;
    active: boolean;
} | {
    "type": "reaction";
    updateRef: string;
    messageId: string;
    by: string;
    reaction: string;
    active: boolean;
} | {
    "type": "confirm";
    updateRef: string;
    confirmId: string;
    by: string;
    answer: ConfirmAnswer;
} | {
    "type": "reject";
    updateRef: string;
    reason: RejectReason;
};
