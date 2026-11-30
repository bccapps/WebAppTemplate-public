import type { HostPorts } from '../actions/ports';
import type { CoreConfig, EngineEvent } from '../core/types';
import type { ConversationStore } from '../store/ConversationStore';
import type { CycleResult, HostOptions } from './types';
/**
 * Hosts conversations: the façade's instances in memory, their snapshots in the store, one writer per conversation (S1:
 * an in-process mutex, then the lease of the snapshot row), the actions of every step executed in order (S5), the
 * snapshot saved before the call returns (S2), time that never goes backwards (S3), a poisoned core rebuilt (S6).
 *
 * `submit` returning IS the acknowledgement: it returns after the snapshot that follows the input's step was saved. When
 * it throws (lease held elsewhere, lease lost, core unusable) the input is not acknowledged: the caller keeps it and retries.
 */
export declare class ConversationHost {
    #private;
    private readonly store;
    private readonly options;
    readonly workerId: string;
    constructor(store: ConversationStore, options: HostOptions, ports: HostPorts);
    /** Creates the conversation from its configuration; false (and nothing changes) when it already exists. */
    open(config: CoreConfig): Promise<boolean>;
    /** Steps the core with the caller's events, executes the actions, saves, then returns (= acknowledges). */
    submit(conversationId: string, events: readonly EngineEvent[]): Promise<CycleResult>;
    /** The scheduler's entry: sends a `tick` for a wake the scheduler reserved (S4). */
    tickClaimed(conversationId: string, wakeAt: number): Promise<CycleResult>;
    /** Drops the cached instance (the next call restores it from the store). */
    evict(conversationId: string): void;
    /** Frees every cached instance (shutdown). */
    close(): void;
}
