export declare const isRoomId: (value: unknown) => value is string;
export declare const isEventId: (value: unknown) => value is string;
export declare const isUserId: (value: unknown) => value is string;
/** The server part of a user id (`example.org`, `example.org:8448`). */
export declare function serverOf(userId: string): string;
/** True when two user ids name the same person: the localpart is case-sensitive, the server name is not. */
export declare function sameUser(a: string, b: string): boolean;
/** `bot:example.org` for `@bot:example.org` when it fits an audience (`[A-Za-z0-9_.:-]`); null otherwise (the host then names one). */
export declare function instanceOfUser(userId: string): string | null;
/**
 * The raw id the host and the connector hash for one event of one room (`refOf(eventRawId(room, event))`): the `messageRef`,
 * `replyToRef` and an edit's `target.messageId` carry that keyed ref. The room is part of it, so a reply that names an event
 * of ANOTHER room (an event id is not a secret) never matches a card the host sent elsewhere. A host that kept the `sent` event
 * ids of a delivery (`ExecuteOutcome.sent`) hashes `eventRawId(<room it sent to>, <event id>)` to resolve a `replyToRef`.
 */
export declare function eventRawId(roomId: string, eventId: string): string;
/**
 * A transaction id (`PUT …/send/{type}/{txnId}`, `…/redact/{eventId}/{txnId}`) derived from the parts of what is sent: the
 * same delivery key, room and chunk give the same id on every retry. The homeserver answers a repeated id with the event it
 * already made only WITHIN its transaction cache window (spec: a transaction id is scoped to one device — one access token — and
 * one endpoint; how long a server keeps it is its own choice: Synapse's retention is « à confirmer »), so a resend after that
 * window, or from another device, can make a second message. `vcc` + 32 base64url characters (192 bits).
 */
export declare function txnIdOf(...parts: readonly string[]): string;
/** A short digest of a content object, to give two different edits of one message two transaction ids. */
export declare function contentDigest(content: unknown): string;
