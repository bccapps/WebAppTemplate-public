/** True for a channel kind (`telegram`, `a2a`): lower case, no `:` (it is a field of the audience and of the `updateRef`), 32 characters at most. */
export declare function isChannelKind(channel: string): boolean;
/** HMAC-SHA256 refs of raw channel ids, per channel (the channel is part of the input: one id on two channels differs). */
export declare class ChannelRefHasher {
    #private;
    constructor(key: Uint8Array);
    /** `r1:` + 43 base64url characters (256 bits): within the contract's 256 bytes, never reversible without the key. */
    ref(channel: string, rawId: string): string;
    /** The `refOf` of a `ParseContext` for one channel. */
    forChannel(channel: string): (rawId: string) => string;
}
/**
 * An `updateRef` namespaced by channel and instance (`telegram:bot42:1001`): two bots' `update_id` never collide in the
 * core's dedupe memory. The native id is a counter or an event id of the channel, never a content.
 */
export declare function namespacedUpdateRef(channel: string, instance: string, nativeId: string | number): string;
