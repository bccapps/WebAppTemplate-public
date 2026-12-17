/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { AddressDirectory } from "./AddressDirectory";
import type { AnswerGate } from "./AnswerGate";
import type { Conversation } from "./Conversation";
import type { DeliverResponse } from "./DeliverResponse";
import type { EmbedResponse } from "./EmbedResponse";
import type { FallbackReply } from "./FallbackReply";
import type { GateResult } from "./GateResult";
import type { GateVerdict } from "./GateVerdict";
import type { InboundEvent } from "./InboundEvent";
import type { PortFailure } from "./PortFailure";
import type { Question } from "./Question";
import type { RenderResponse } from "./RenderResponse";
import type { SlotEntry } from "./SlotEntry";
import type { StoreLoadResponse } from "./StoreLoadResponse";
import type { StoreSaveResponse } from "./StoreSaveResponse";
import type { Ticket } from "./Ticket";
/**
 * An event of `step`. All but `inbound` carry `t` themselves.
 */
export type EngineEvent = {
    "type": "inbound";
    inbound: InboundEvent;
} | {
    "type": "tick";
    t: number;
} | {
    "type": "conversation";
    t: number;
    conversation: Conversation;
} | {
    "type": "replying";
    t: number;
    participantId: string;
    active: boolean;
    /**
     * The participant id the agent is answering (whose line it replies to). Addressing (lot A2) opens the sticky
     * and the invited windows for THAT participant when the reply ends; absent = the last human who wrote (the
     * documented fallback).
     */
    inReplyTo?: string;
} | {
    "type": "focus";
    t: number;
    participantId: string;
    target?: string;
} | {
    "type": "directory";
    t: number;
    directory: AddressDirectory;
} | {
    "type": "commandSlots";
    t: number;
    slots: {
        [key in string]?: Array<SlotEntry>;
    };
} | {
    "type": "confirmOpen";
    t: number;
    confirmId: string;
    participantId: string;
    expiresAt: number;
    remindAt?: number;
    /**
     * Only lines from this surface answer; absent = any surface.
     */
    surface?: string;
    /**
     * The id of the message that carries the prompt: a line replying to it (`text.replyTo`) is read as an answer
     * to THIS confirmation (docs/contract.md §3.10, precedence); it must still hold a confirmation word, else
     * it stays a message. Absent = the prompt cannot be replied to.
     */
    messageId?: string;
    /**
     * The question is still being SPOKEN (since 1.11.0): the confirmation opens unarmed, answers nothing (what is heard
     * while the question plays, its own echo among it, is not an answer) and holds no deadline, until the host sends
     * `confirmArm` when the speech ended. `expiresAt` and `remindAt` then count from that instant (the wait they give
     * counted from `t`, kept whole). A host that never arms it gets it armed `ARM_WAIT_MS` (30 s) after `t`. Absent or
     * `false` = armed at `t`, the behaviour before 1.11.0. A host sends it only to a core whose `schemaVersion` is at
     * least 1.11.0: an older core refuses the unknown field.
     */
    armAfterSpeech?: boolean;
} | {
    "type": "confirmArm";
    t: number;
    confirmId: string;
} | {
    "type": "confirmCancel";
    t: number;
    confirmId: string;
} | {
    "type": "ask";
    t: number;
    ticketId: string;
    question: Question;
    /**
     * Participant ids that may answer.
     */
    recipients: Array<string>;
    /**
     * The typed answers the projection of the question accepted, by surface id (`util project`, merged over the
     * recipients' languages): a typed reply only counts on the surface where the numbered list was shown.
     */
    fallbackReplies: {
        [key in string]?: Array<FallbackReply>;
    };
    /**
     * Absent = no gate: a valid answer closes the ticket directly.
     */
    gate?: AnswerGate;
} | {
    "type": "cancel";
    t: number;
    ticketId: string;
    /**
     * A code of the app matching `^[A-Za-z0-9_.:-]{1,64}$` (refused by E2 otherwise).
     */
    reason: string;
} | {
    "type": "reopen";
    t: number;
    ticketId: string;
    /**
     * New expiry; absent = the stored one.
     */
    expiresAt?: number;
} | {
    "type": "revoke";
    t: number;
    ticketId: string;
    participantId: string;
} | {
    "type": "ticketSync";
    t: number;
    ticket: Ticket;
    writeId?: number;
    applied?: boolean;
} | {
    "type": "answerChecked";
    t: number;
    ticketId: string;
    updateRef: string;
    verdict: GateVerdict;
} | {
    "type": "proofConsumed";
    t: number;
    ticketId: string;
    /**
     * The claim's token.
     */
    until: number;
    valid: boolean;
} | {
    "type": "answerApplied";
    t: number;
    ticketId: string;
    until: number;
    result: GateResult;
} | {
    "type": "outcomeDispatched";
    t: number;
    ticketId: string;
    attempt: number;
    ok: boolean;
} | {
    "type": "rendered";
    t: number;
    response: RenderResponse;
} | {
    "type": "embedded";
    t: number;
    response: EmbedResponse;
} | {
    "type": "stored";
    t: number;
    response: StoreSaveResponse;
} | {
    "type": "loaded";
    t: number;
    response: StoreLoadResponse;
} | {
    "type": "delivered";
    t: number;
    response: DeliverResponse;
} | {
    "type": "portFailed";
    t: number;
    failure: PortFailure;
};
