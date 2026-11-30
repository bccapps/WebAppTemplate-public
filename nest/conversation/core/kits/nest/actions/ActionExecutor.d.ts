/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { EngineAction, EngineEvent } from '../core/types';
import type { HostPorts } from './ports';
import type { KitTracer } from './tracer';
/** What an execution needs: the conversation and the time to stamp the responses with (never behind the core's last `t`). */
export interface ExecutionContext {
    conversationId: string;
    now(): number;
}
/**
 * Executes the actions of a `StepResult` in the order the core rendered them, one at a time (S5), and returns the events
 * to give the core back, in the order of the actions that produced them. It never throws: a port that fails answers
 * `portFailed`; a ticket write that throws is traced and left without a `ticketSync` (the core drops it after its timeout).
 */
export declare class ActionExecutor {
    #private;
    private readonly ports;
    private readonly tracer;
    constructor(ports: HostPorts, tracer: KitTracer);
    run(actions: readonly EngineAction[], context: ExecutionContext): Promise<EngineEvent[]>;
}
