/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { EngineAction, EngineEvent } from '../core/types';
import type { HandlerContext, HostHandlers } from './ports';
import type { KitTracer } from './tracer';
type Action<T extends EngineAction['type']> = Extract<EngineAction, {
    type: T;
}>;
/** What a handler failure means for the core, per action (see `HostHandlers`). */
export interface GateRunner {
    checkAnswer(action: Action<'checkAnswer'>): Promise<EngineEvent[]>;
    consumeProof(action: Action<'consumeProof'>): Promise<EngineEvent[]>;
    applyAnswer(action: Action<'applyAnswer'>): Promise<EngineEvent[]>;
    dispatchOutcome(action: Action<'dispatchOutcome'>): Promise<EngineEvent[]>;
}
/**
 * Wraps the optional gate handlers: the answer the core waits for is built here, from the handler's result or, when it
 * throws, from the safe reading of the failure. Without a handler: no response and a `conv.kit.unhandled` trace.
 */
export declare function gateRunner(handlers: HostHandlers, context: HandlerContext, now: () => number, tracer: KitTracer): GateRunner;
export {};
