export declare const isSnowflake: (value: unknown) => value is string;
export declare const isInteractionToken: (value: unknown) => value is string;
/** The creation time (ms) a snowflake encodes, or null when it is not one. */
export declare function snowflakeMs(id: unknown): number | null;
/** An outbound address: a channel id (DM, text channel, thread), or `user:<id>` for a user the connector opens a DM with. */
export type ParsedAddress = {
    readonly kind: 'channel' | 'user';
    readonly id: string;
};
export declare function parseAddress(address: unknown): ParsedAddress | null;
/** The address form of a user (`user:<id>`). */
export declare const userAddress: (userId: string) => string;
/** The channel ref of a message the connector sent (`ExecuteOutcome.sent`, what `edit` and `delete` take): `<channel>:<message>`. */
export declare function sentRefOf(channel: string, message: string): string;
/** The channel and the message of a sent ref, or null when it is not the form `sentRefOf` writes. */
export declare function parseSentRef(ref: string): {
    readonly channel: string;
    readonly message: string;
} | null;
/** A file a person sent, named by its message and its own id (its address is signed and expires: it is read again when the file is fetched). */
export declare function attachmentRefOf(channel: string, message: string, attachment: string): string;
/** The parts of an attachment ref, or null when it is not the form `attachmentRefOf` writes. */
export declare function parseAttachmentRef(ref: unknown): {
    readonly channel: string;
    readonly message: string;
    readonly attachment: string;
} | null;
/**
 * The raw id the host and the connector hash for the channel's own message (`refOf(messageRawId(channel, message))`): the
 * `messageRef` of an inbound update carries that keyed ref, never the pair. A host that kept the `sent` refs hashes the same raw id.
 */
export declare function messageRawId(channel: string, message: string): string;
/** The raw id hashed for a sender (`refOf(userRawId(user))`): a Discord user id is global, so the application is not part of it. */
export declare function userRawId(user: string): string;
