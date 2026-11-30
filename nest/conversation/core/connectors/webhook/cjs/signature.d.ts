export declare const SIGNATURE_VERSION = "v1";
export declare const HEADER_TIMESTAMP = "x-vcc-timestamp";
export declare const HEADER_SIGNATURE = "x-vcc-signature";
export declare const HEADER_IDEMPOTENCY = "idempotency-key";
/** Same format as AgentHub's notification webhook secrets (`whsec_` + 43 base64url characters): already masked and scanned. */
export declare const WEBHOOK_SECRET_PREFIX = "whsec_";
/** A secret shorter than this is refused at signing time (`SECRET_WEAK`): a generated one has 49 characters. */
export declare const MIN_SECRET_CHARS = 32;
/** A new signing secret: `prefix` + 32 random bytes in base64url. Shown to its owner ONCE; the host stores it as a secret. */
export declare function generateWebhookSecret(prefix?: string): string;
/** The two headers of a signed call, for the secrets in force (the first is the current one). */
export declare function signWebhook(secrets: readonly string[], timestampSeconds: number, body: string): {
    readonly timestamp: string;
    readonly signature: string;
};
export type SignatureRefusal = 'MISSING_SIGNATURE' | 'BAD_TIMESTAMP' | 'BAD_SIGNATURE' | 'STALE_TIMESTAMP';
export type SignatureVerdict = {
    readonly ok: true;
} | {
    readonly ok: false;
    readonly code: SignatureRefusal;
};
/**
 * Receiver-side check of a call: `timestamp` and `signature` are the values of `X-VCC-Timestamp` and `X-VCC-Signature`,
 * `body` the EXACT bytes received (before any JSON parsing), `secret` the receiver's secret (an array while it rotates),
 * `toleranceMs` how far the timestamp may be from `now` (ms; 5 minutes is usual), `now` the receiver's clock (ms).
 * Constant time on the signature. The signature is judged first, so `STALE_TIMESTAMP` is only ever said of an authentic
 * call. Throws `RangeError` on a tolerance that is not a positive number (a setup mistake: fail closed, never open).
 */
export declare function verifyWebhookSignature(secret: string | readonly string[], timestamp: string | undefined, body: string | Uint8Array, signature: string | undefined, toleranceMs: number, now: number): SignatureVerdict;
