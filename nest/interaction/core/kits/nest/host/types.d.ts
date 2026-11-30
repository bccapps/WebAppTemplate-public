/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ConversationCoreFactory, CoreVersionSource } from '../core/facade';
import type { CoreError, EngineAction, EngineEvent } from '../core/types';
import type { Clock, Sleep } from '../util/clock';
/** Where a cycle is, for `HostOptions.onPhase`. */
export type CyclePhase = 'stepped' | 'executed' | 'saved';
/** Observes a cycle (traces, and the tests' simulated crashes: an observer that throws aborts the cycle at that point). */
export type PhaseObserver = (phase: CyclePhase, context: {
    conversationId: string;
    round: number;
}) => void | Promise<void>;
export interface HostOptions {
    /** The façade's `ConversationCore` (or any `ConversationCoreFactory`). */
    core: ConversationCoreFactory;
    /** The façade's `coreVersions` (checked at construction against the accepted schema range, kits/CONTRACT.md §1). */
    coreVersions: CoreVersionSource;
    clock?: Clock;
    sleep?: Sleep;
    /** Names this worker in the lease column (default: a random UUID). */
    workerId?: string;
    /** Lease length; every round of a cycle renews it (default 30 000). */
    leaseMs?: number;
    /** How long a call waits for a lease another worker holds before `ConversationBusyError` (default 5 000). */
    leaseWaitMs?: number;
    /** Pause between two attempts at a held lease (default 25). */
    leasePollMs?: number;
    /** Instances kept in memory (default 256). */
    registryCapacity?: number;
    /** Most rounds (step, execute, answer) of one cycle (default 32). */
    maxRounds?: number;
    onPhase?: PhaseObserver;
}
/**
 * What a cycle did. `actions` is every action the core rendered, in order, over all rounds (the corpus's `core.out`);
 * `fed` every event the kit sent the core, in order (the corpus's `core.in`: the caller's, clamped to the clock, then
 * the responses the kit built).
 */
export interface CycleResult {
    conversationId: string;
    actions: EngineAction[];
    fed: EngineEvent[];
    errors: CoreError[];
    wakeAt: number | undefined;
    /** How many `step` calls the cycle made (the caller's events, then one per round of responses). */
    rounds: number;
    revision: number;
    lastT: number;
}
