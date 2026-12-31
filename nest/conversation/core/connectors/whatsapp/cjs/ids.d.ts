export declare const isMediaId: (value: unknown) => value is string;
export declare const isPhoneNumberId: (value: unknown) => value is string;
/** The person's WhatsApp id: digits only (no `+`, no spaces). */
export declare const isWaId: (value: unknown) => value is string;
export declare const isWamid: (value: unknown) => value is string;
/**
 * The raw id the host and the connector hash for the channel's own message (`refOf(messageRawId(wamid))`): the `messageRef` and
 * the `replyToRef` of an inbound update carry that keyed ref, never the id. A host that kept the `sent` refs of a delivery (the
 * `wamid`s) hashes the same raw id and so can resolve a `replyToRef` to the card it answers.
 */
export declare function messageRawId(wamid: string): string;
/** The raw id hashed for a sender (`refOf(userRawId(number, waId))`): the business number is part of it (one person, one chat per number). */
export declare function userRawId(phoneNumberId: string, waId: string): string;
/** The raw id hashed into the `updateRef` of a message: the `wamid` itself would put the sender's number (base64) in the dedupe key. */
export declare function updateRawId(wamid: string): string;
