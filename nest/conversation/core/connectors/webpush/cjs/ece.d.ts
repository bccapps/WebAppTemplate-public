import type { ECDH } from 'node:crypto';
/** The record size written in the header (RFC 8291 §4: at least 18; 4096 is what browsers and `web-push` use). */
export declare const RECORD_SIZE = 4096;
/** The whole body a push service must accept (RFC 8030 §7.2 / RFC 8291 §4): the wire bound of this connector. */
export declare const MAX_BODY_BYTES = 4096;
/** An uncompressed P-256 point, and the receiver's auth secret. */
export declare const PUBLIC_KEY_BYTES = 65;
export declare const AUTH_BYTES = 16;
/** Salt, record size, key id length, key id. */
export declare const HEADER_BYTES: number;
/** 4096 - 86 (header) - 16 (tag) - 1 (delimiter) = 3993: the largest plaintext (RFC 8291 §4). */
export declare const MAX_PLAINTEXT_BYTES: number;
export type EncryptionRefusal = 'PAYLOAD_TOO_LARGE' | 'SUBSCRIPTION_INVALID';
/** Thrown for a refusal; the message is the code (never a key). */
export declare class EncryptionError extends Error {
    readonly code: EncryptionRefusal;
    constructor(code: EncryptionRefusal);
}
/** The browser's keys of a subscription, decoded: `p256dh` (65 bytes, uncompressed P-256 point) and `auth` (16 bytes). */
export interface SubscriptionKeys {
    readonly p256dh: Uint8Array;
    readonly auth: Uint8Array;
}
/** The two values RFC 8291 §3.3-3.4 derive for the one record: the content encryption key and the nonce. */
export interface ContentKeys {
    readonly cek: Buffer;
    readonly nonce: Buffer;
}
/** RFC 8291 §3.4 and RFC 8188 §2.2-2.3: PRK_key = HKDF-Extract(auth, ecdh), IKM = Expand("WebPush: info\0" ‖ ua ‖ as, 32), then the CEK and the nonce from the salt. */
export declare function deriveContentKeys(input: {
    ecdhSecret: Uint8Array;
    keys: SubscriptionKeys;
    asPublic: Uint8Array;
    salt: Uint8Array;
}): ContentKeys;
/**
 * The deterministic core: encrypts `data` for `keys` with the GIVEN ephemeral key pair and salt. Only the RFC 8291 §5 test vector and
 * the specs call it directly (a fresh pair and salt are what makes each message safe); `encryptWebPush` is the public door.
 */
export declare function encryptWithEntropy(data: Uint8Array, keys: SubscriptionKeys, entropy: {
    ephemeral: ECDH;
    salt: Uint8Array;
}, padBlock?: number): Buffer;
/**
 * The body of a Web Push request for `data` (at most `MAX_PLAINTEXT_BYTES`, else `PAYLOAD_TOO_LARGE`): a fresh ephemeral P-256 key
 * and a fresh random salt every call. The result is at most `MAX_BODY_BYTES`. `padBlock` rounds the plaintext up to a multiple of it
 * (1 = no padding). A subscription key that is not a P-256 point is `SUBSCRIPTION_INVALID`.
 */
export declare function encryptWebPush(data: Uint8Array, keys: SubscriptionKeys, padBlock?: number): Buffer;
