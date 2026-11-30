import type { CoreConfig, EngineEvent, StepResult } from './types.js';
/**
 * One conversation. `open` and `restore` throw a `ConversationCoreError` when the core refuses the configuration or the
 * snapshot. Single writer: the host serialises the calls of one instance.
 */
export declare class ConversationCore {
    #private;
    private constructor();
    /** Creates a conversation from its configuration. Throws when the core refuses it. */
    static open(config: CoreConfig): ConversationCore;
    /** Recreates a conversation from a snapshot (`snapshot()`): an opaque JSON text the host stored. */
    static restore(snapshot: string): ConversationCore;
    /** Applies events in order. A refused event does not throw: `ok: false` and `error` say what and where. */
    step(events: readonly EngineEvent[]): StepResult;
    /** The live state as an opaque JSON text, restorable with `ConversationCore.restore`. */
    snapshot(): string;
    /** Frees the WASM instance. Idempotent; every other call then throws `CLOSED`. */
    close(): void;
}
