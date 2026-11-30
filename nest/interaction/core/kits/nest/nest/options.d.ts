/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { HostPorts } from '../actions/ports';
import type { HostOptions } from '../host/types';
import type { SchedulerOptions } from '../scheduler/TickScheduler';
import type { TicketStore } from '../tickets/TicketStore';
export interface PollerOptions {
    /** Default true. Without it the app calls `TickScheduler.pollOnce()` itself. */
    enabled?: boolean;
    /** Delay between two polls (default 1 000). */
    intervalMs?: number;
}
/**
 * What an app gives `ConversationKitModule.forRoot`. `tickets` defaults to the reference `TypeOrmTicketStore` (tables
 * `VCC_ENTITIES`); an app with its own ticket tables passes its `TicketStore` (and lists `VCC_SNAPSHOT_ENTITIES` only).
 */
export interface ConversationKitOptions extends HostOptions, Omit<HostPorts, 'tickets'>, SchedulerOptions {
    tickets?: TicketStore;
    poller?: PollerOptions;
    /** Name of the TypeORM data source the tables live in (default: the default one). */
    dataSource?: string;
}
