/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { DataSource } from 'typeorm';
import type { Ticket } from '../core/types';
import type { TicketStore, TicketWrite, TicketWriteResult } from './TicketStore';
/**
 * The reference `TicketStore` (docs/contract.md §4): every write is ONE statement, `UPDATE … WHERE id AND status AND <claim or
 * dispatch condition> AND <expiry condition>`, and `applied` is `affected > 0`. Portable: QueryBuilder only, no Postgres-only
 * SQL, so the statement is the same on SQLite.
 */
export declare class TypeOrmTicketStore implements TicketStore {
    #private;
    constructor(dataSource: DataSource);
    write(write: TicketWrite): Promise<TicketWriteResult>;
    read(conversationId: string, ticketId: string): Promise<Ticket | null>;
}
