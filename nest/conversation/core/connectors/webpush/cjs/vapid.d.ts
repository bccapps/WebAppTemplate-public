import type { SecretRef } from '../../core/cjs/index.js';
/** The pair as AgentHub stores it (`ac_notification_channel`, `web-push`'s `generateVAPIDKeys()`): a base64url uncompressed public point (65 bytes) and a base64url private scalar (32 bytes). */
export interface VapidKeys {
    readonly publicKey: string;
    readonly privateKey: SecretRef;
    /**
     * The `sub` claim for this delivery (`mailto:` address or `https:` URL), when the host reads it with the pair (the operator's
     * address from its settings). It wins over the connector's static `contact`; a value of another shape is ignored (static one used).
     */
    readonly contact?: string;
}
/** Lifetime of a token (RFC 8292 §2: at most 24 hours from the request; half of it leaves room for a skewed clock). */
export declare const VAPID_TOKEN_SECONDS: number;
export type VapidRefusal = 'VAPID_KEY_MISSING' | 'VAPID_KEY_INVALID' | 'VAPID_KEY_MISMATCH';
/** Thrown for a refusal; the message is the code. */
export declare class VapidError extends Error {
    readonly code: VapidRefusal;
    constructor(code: VapidRefusal);
}
/** The public point of a pair, validated (65 bytes, uncompressed); null when it is not one. Shared by the constructor check and the signature. */
export declare function decodeVapidPublicKey(publicKey: unknown): Buffer | null;
/** The ES256 JWT: header `{typ, alg}`, claims `{aud, exp, sub}` (the order of the RFC 8292 §2.4 example), signature r ‖ s (JWS, not DER). */
export declare function vapidJwt(keys: VapidKeys, claims: {
    audience: string;
    subject: string;
    nowSeconds: number;
}): string;
/** `vapid t=<jwt>, k=<public key>`: the `Authorization` value for an `aes128gcm` push (RFC 8292 §3). */
export declare function vapidAuthorization(keys: VapidKeys, claims: {
    audience: string;
    subject: string;
    nowSeconds: number;
}): string;
