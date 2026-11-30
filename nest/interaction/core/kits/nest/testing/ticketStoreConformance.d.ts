import type { ConversationCoreFactory } from '../core/facade';
import type { TicketStore } from '../tickets/TicketStore';
/** What the suite needs from an implementation under test. */
export interface TicketStoreHarness {
    store: TicketStore;
    /** Another store on its OWN connection to the same data (another worker): the races use it when given. */
    another?: () => Promise<TicketStore>;
    dispose(): Promise<void>;
}
export interface TicketStoreConformanceOptions {
    /** Suite name, e.g. `TypeOrmTicketStore on SQLite`. */
    name: string;
    create(): Promise<TicketStoreHarness>;
    /** The real core: enables the « two engines racing one ticket » tests. */
    core?: ConversationCoreFactory;
}
/**
 * The conformance suite of `TicketStore` (kits/CONTRACT.md S5, docs/contract.md §4, docs/engine.md §11.2): a store passes it
 * or it is not a store the core can run on. Reusable as is by the vx-public `interaction` module on its own tables:
 * `describeTicketStoreConformance({ name, create })` with a `create` that builds its `TicketStore` on a fresh database.
 */
export declare function describeTicketStoreConformance(options: TicketStoreConformanceOptions): void;
