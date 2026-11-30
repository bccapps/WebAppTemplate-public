export interface WebPushSubscription {
    readonly endpoint: string;
    readonly p256dh: string;
    readonly auth: string;
}
/** Longest address read (an endpoint of 2 048 characters and two short keys fit many times over). */
export declare const MAX_ADDRESS_CHARS = 4096;
/** The `ChannelTarget.address` of a subscription (what the host stores and hands to the registry). */
export declare function webPushAddress(subscription: WebPushSubscription): string;
/** The decoded keys of an address, or null for anything that is not `{ endpoint: string, keys: { p256dh, auth } }` with base64url keys of 65 and 16 bytes (RFC 8291 §3.2): checked here, before anything is signed or encrypted. */
export declare function parseWebPushAddress(address: unknown): {
    endpoint: string;
    p256dh: Buffer;
    auth: Buffer;
} | null;
