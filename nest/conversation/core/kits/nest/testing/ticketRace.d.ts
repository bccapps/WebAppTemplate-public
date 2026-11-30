import type { ConversationCoreFactory } from '../core/facade';
import type { TicketStoreHarness } from './ticketStoreConformance';
type HarnessGetter = () => TicketStoreHarness;
/** Concurrent writers on one line: the conditional write is the only arbiter. */
export declare function raceStoreSuite(harness: HarnessGetter, core: ConversationCoreFactory | undefined): void;
export {};
