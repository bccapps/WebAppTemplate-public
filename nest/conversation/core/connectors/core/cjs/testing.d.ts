import type { Connector, ParseContext } from './connector.js';
import type { VerifiedUpdate, VerifiedVia } from './webhook.js';
/** A fixture's JSON as the `VerifiedUpdate` `parseUpdate` takes. */
export declare function verifiedFixture(body: unknown, via?: VerifiedVia, source?: string): VerifiedUpdate;
/**
 * The conformance check every N lot calls (docs/connectors.md §7, rule (a)): `parseUpdate` refuses an object that is
 * not a `VerifiedUpdate` this package built (it throws, or returns no update), even when it carries a body the
 * connector would parse. `validBody` is a fixture the connector turns into at least one update when verified.
 */
export declare function assertParseRefusesUnverified(connector: Connector, context: ParseContext, validBody: unknown): void;
