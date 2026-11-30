/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { DeliverRequest } from "./DeliverRequest";
import type { EmbedRequest } from "./EmbedRequest";
import type { LogRecord } from "./LogRecord";
import type { RenderRequest } from "./RenderRequest";
import type { ReopenOutcome } from "./ReopenOutcome";
import type { Resolution } from "./Resolution";
import type { StoreLoadRequest } from "./StoreLoadRequest";
import type { StoreSaveRequest } from "./StoreSaveRequest";
import type { Ticket } from "./Ticket";
import type { TicketAnswer } from "./TicketAnswer";
import type { TicketExpectation } from "./TicketExpectation";
import type { TicketNotifyReason } from "./TicketNotifyReason";
import type { TicketOutcome } from "./TicketOutcome";
/**
 * An action of `step`, in the order the host carries them out.
 */
export type EngineAction = {
    "type": "resolved";
    resolution: Resolution;
} | {
    "type": "persistTicket";
    ticket: Ticket;
    expected?: TicketExpectation;
    /**
     * This write's number (the engine's counter, kept in its snapshot): the `ticketSync` that answers it echoes it.
     */
    writeId: number;
} | {
    "type": "notifyTicket";
    ticketId: string;
    recipients: Array<string>;
    reason: TicketNotifyReason;
} | {
    "type": "checkAnswer";
    ticketId: string;
    updateRef: string;
    answer: TicketAnswer;
} | {
    "type": "consumeProof";
    ticketId: string;
    updateRef: string;
    participantId: string;
    until: number;
} | {
    "type": "applyAnswer";
    ticketId: string;
    answer: TicketAnswer;
    until: number;
} | {
    "type": "dispatchOutcome";
    outcome: TicketOutcome;
    attempt: number;
} | {
    "type": "reopened";
    ticketId: string;
    outcome: ReopenOutcome;
} | {
    "type": "confirmRemind";
    confirmId: string;
    participantId: string;
} | {
    "type": "confirmExpired";
    confirmId: string;
} | {
    "type": "render";
    request: RenderRequest;
} | {
    "type": "embed";
    request: EmbedRequest;
} | {
    "type": "storeSave";
    request: StoreSaveRequest;
} | {
    "type": "storeLoad";
    request: StoreLoadRequest;
} | {
    "type": "deliver";
    request: DeliverRequest;
} | {
    "type": "log";
    record: LogRecord;
};
