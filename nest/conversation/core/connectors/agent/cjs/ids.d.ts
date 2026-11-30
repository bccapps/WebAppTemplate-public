/** The ids a peer picks for its messages and its agents: visible ASCII, no blanks, bounded. */
export declare const MESSAGE_ID_SHAPE: RegExp;
export declare const AGENT_ID_SHAPE: RegExp;
/** Raw id of a message the PEER wrote (`messageRef`). */
export declare function inboundMessageRawId(peerId: string, messageId: string): string;
/** Raw id of a message WE sent to the peer: `deliveryId` is what `ExecuteOutcome.sent` holds (the wire id, `refOf(outboundMessageRawId(...))`) and what the peer's `inReplyTo` echoes. */
export declare function sentMessageRawId(peerId: string, deliveryId: string): string;
/**
 * Raw id of the message id WE put on the wire for a delivery: the host's `refOf` of it (a keyed hash, `r1:…`) is the `messageId` and
 * the `Idempotency-Key` the peer sees, and the id it echoes in `inReplyTo`. The delivery key itself (`t:<ticket>`) never leaves the host.
 */
export declare function outboundMessageRawId(peerId: string, deliveryKey: string): string;
/** Raw id of the sender: one agent of one peer (a peer cannot speak in another peer's namespace). */
export declare function senderRawId(peerId: string, agentId: string): string;
/** The dedupe key of a message: `agent:<instance>:<hash of peer and message id>` (22 base64url characters of SHA-256; never the id itself). */
export declare function agentUpdateRef(instance: string, peerId: string, messageId: string): string;
