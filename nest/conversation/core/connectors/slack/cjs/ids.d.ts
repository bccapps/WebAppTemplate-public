export declare const isTeamId: (value: unknown) => value is string;
/** A conversation id (`C…` channel, `G…` private channel, `D…` direct message). */
export declare const isChannelId: (value: unknown) => value is string;
export declare const isUserId: (value: unknown) => value is string;
/** A where-to-send address: a conversation, or a user (Slack opens the direct message). */
export declare const isAddress: (value: unknown) => value is string;
/** A file id (`F…`). */
export declare const isFileId: (value: unknown) => value is string;
export declare const isTs: (value: unknown) => value is string;
/**
 * The channel ref of a message the connector sent (`ExecuteOutcome.sent`, what `edit` and `delete` take): `<conversation>:<ts>`.
 * The conversation is the one Slack answered with (a direct message is `D…`, even when the address was a user id), because
 * `chat.update` and `chat.delete` need it.
 */
export declare function sentRefOf(channel: string, ts: string): string;
/** The conversation and the `ts` of a sent ref, or null when it is not the form `sentRefOf` writes. */
export declare function parseSentRef(ref: string): {
    readonly channel: string;
    readonly ts: string;
} | null;
/**
 * The raw id the host and the connector hash for the channel's own message (`refOf(messageRawId(channel, ts))`): the `messageRef`
 * and the `replyToRef` of an inbound update carry that keyed ref, never the pair. A host that kept the `sent` refs of a delivery
 * hashes the same raw id (`messageRawId` of the ref's two parts) and so can resolve a `replyToRef` to the card it answers.
 */
export declare function messageRawId(channel: string, ts: string): string;
/** The raw id hashed for a sender (`refOf(userRawId(team, user))`): the workspace is part of it (a user id is only unique per workspace). */
export declare function userRawId(team: string, user: string): string;
