import type { Connector, ParseContext } from './connector.js';
import type { HttpClient } from './http.js';
import type { VerifiedUpdate, VerifiedVia } from './webhook.js';
/** A fixture's JSON as the `VerifiedUpdate` `parseUpdate` takes. */
export declare function verifiedFixture(body: unknown, via?: VerifiedVia, source?: string): VerifiedUpdate;
/**
 * The conformance check every N lot calls (docs/connectors.md §7, rule (a)): `parseUpdate` refuses an object that is
 * not a `VerifiedUpdate` this package built (it throws, or returns no update), even when it carries a body the
 * connector would parse. `validBody` is a fixture the connector turns into at least one update when verified.
 */
export declare function assertParseRefusesUnverified(connector: Connector, context: ParseContext, validBody: unknown): void;
/**
 * The conformance check of an `HttpClient` (docs/connectors.md §3: the contract every connector relies on; run it on a host
 * adapter over `throttledFetch` too). The client must reach a LOOPBACK address (a guarded client is built with `allowPrivate`).
 * It sends `bodyBytes` exactly (non-UTF-8 bytes included), returns `bytes` for a `responseType: 'bytes'` 2xx and decodes a
 * non-2xx body as text, and honours `signal`: aborted mid-exchange, it answers `TIMEOUT` at once and the connection is closed
 * (the server sees it), and an already aborted signal sends nothing.
 */
export declare function assertHttpClientConformance(client: HttpClient): Promise<void>;
