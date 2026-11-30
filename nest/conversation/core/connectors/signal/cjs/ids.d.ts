/** A phone number in E.164 form: `+`, a non-zero digit, 6 to 14 more digits. */
export declare const isPhoneNumber: (value: unknown) => value is string;
/** The UUID of an account (ACI), lower case, or null when the value is not one (signal-cli writes it lower case; upper case is folded). */
export declare function uuidOf(value: unknown): string | null;
/** A send time (ms since the epoch): the only message id Signal has, with the author. A positive safe integer. */
export declare const isSignalTimestamp: (value: unknown) => value is number;
/** True when `value` holds 7 or more digits in a row once its separators (spaces, `.`, `-`, `_`, `:`, parentheses, `+`) are removed: it looks like a phone number. */
export declare const looksLikePhoneNumber: (value: string) => boolean;
/**
 * An instance label (the audience of the channel and the namespace of its `updateRef`s): 1-64 of `[A-Za-z0-9_.:-]` and NEVER a
 * run of 7 digits or more, separators (`.`, `-`, `_`, `:`) ignored (`33.612.345.678`), so a phone number (the daemon's account) cannot
 * slip into every `updateRef` and trace through it.
 */
export declare const isInstanceLabel: (value: unknown) => value is string;
/** The raw id hashed for a sender (`refOf(userRawId(instance, uuid))`): the instance is part of it (one person, one chat per account). */
export declare function userRawId(instance: string, uuid: string): string;
/**
 * The raw id the host and the connector hash for one message (`refOf(messageRawId(author, sentAt))`): `messageRef` and
 * `replyToRef` of an inbound update carry that keyed ref. The AUTHOR is part of it (a quote names its author: a timestamp alone
 * would let a person quote another's message id). A host that kept the `sent` time of a delivery hashes
 * `messageRawId(<the bot's own ACI>, <sent>)` to resolve a `replyToRef` to the card it answers.
 */
export declare function messageRawId(authorUuid: string, sentAt: number | string): string;
/** The raw id hashed into an `updateRef`: sender and send time, hashed so neither the UUID nor a time sits in the dedupe key. */
export declare function updateRawId(uuid: string, sentAt: number): string;
