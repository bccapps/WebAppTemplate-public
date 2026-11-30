/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { Ticket, TicketExpectation } from '../core/types';
/** One `persistTicket` of the core. `expected` absent = insertion; present = the conditional write it describes. */
export interface TicketWrite {
    conversationId: string;
    ticket: Ticket;
    expected?: TicketExpectation;
}
/**
 * What the store answers. `applied` is true only when THIS write changed the line (affected rows > 0); `stored` is the
 * line now stored: the core's own `ticket` when it won, the winner's line when it lost, null when no line exists
 * for an update.
 */
export interface TicketWriteResult {
    stored: Ticket | null;
    applied: boolean;
}
/**
 * The host's ticket persistence (docs/contract.md §4, docs/engine.md §11.2). An implementation does each write as ONE
 * conditional statement (`UPDATE … WHERE` conforming to `TicketExpectation`; an insert that loses to an existing line of the
 * same id or of the same `source` + `correlationId` is `applied = false`) and never compares lines to decide: the kit
 * answers the core with `ticketSync { writeId, applied }` built from this result. It may throw (the kit then sends no sync
 * and the core drops the write after its timeout). `describeTicketStoreConformance` (src/testing) is the suite every
 * implementation passes.
 */
export interface TicketStore {
    write(write: TicketWrite): Promise<TicketWriteResult>;
    /** The stored line, or null. Not used by the kit's own cycle: the testkit and the host read through it. */
    read(conversationId: string, ticketId: string): Promise<Ticket | null>;
}
