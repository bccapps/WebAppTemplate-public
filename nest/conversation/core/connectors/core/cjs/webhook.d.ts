/** A webhook call as the host's HTTP layer received it. Header names lower-cased; `rawBody` the exact bytes. */
export interface WebhookRequest {
    readonly method: string;
    readonly headers: Readonly<Record<string, string | undefined>>;
    readonly rawBody: Uint8Array;
    /**
     * The URL's query string, decoded (`hub.mode`, `hub.challenge`), for the `GET` handshakes some channels run (WhatsApp /
     * Meta): the first value of each name, absent when the URL has none. UNSIGNED, like every part of a `GET`: a connector
     * trusts it only for what its own `verifyWebhook` checked (WhatsApp compares the verify token in constant time).
     */
    readonly query?: Readonly<Record<string, string>>;
    /**
     * The host endpoint the call arrived on, as the HOST names it (Slack: `events`, `interactivity`, `commands`), for a
     * connector with several entry points that read their bodies differently (`Connector.decodeBody`). Declared by the host's
     * routing, NEVER read from a header or the body: an unsigned `Content-Type` must not choose how a signed body is read.
     */
    readonly endpoint?: string;
}
/** Why a webhook was refused: a code only, never a header value nor a body excerpt. */
export type WebhookRefusal = 'MISSING_SIGNATURE' | 'BAD_SIGNATURE' | 'STALE_TIMESTAMP' | 'BAD_METHOD' | 'TOO_LARGE' | 'NOT_JSON' | 'NOT_SUPPORTED';
export type WebhookVerdict = {
    readonly ok: true;
} | {
    readonly ok: false;
    readonly code: WebhookRefusal;
};
/** Makes `VerifiedUpdate` nominal for the compiler only; the run-time proof is `isVerified`. */
declare const VERIFIED: unique symbol;
/**
 * How the body was authenticated: a verified webhook, the connector's own authenticated poll (`getUpdates`), or the HOST
 * (`host`: a transport the host already authenticated, through its `PreAuthenticatedDoor` only: `preauth.ts`).
 */
export type VerifiedVia = 'webhook' | 'poll' | 'host';
/** A body whose origin is proven, decoded. Built only by this package (`ingestWebhook`, `ingestPolled`, the door); see `isVerified`. */
export interface VerifiedUpdate {
    readonly [VERIFIED]: true;
    readonly via: VerifiedVia;
    readonly body: unknown;
    /** Only with `via: 'host'`: who the host says it authenticated (a pseudo-peer id such as `a2a.<key id>`), an id, never a credential. */
    readonly source?: string;
}
/** Brands a parsed body (package-internal: `ingest.ts`, `testing.ts`; not exported by `index.ts`). */
export declare function brandVerified(body: unknown, via: VerifiedVia, source?: string): VerifiedUpdate;
/** True only for an object `brandVerified` built (so `ingestWebhook` / `ingestPolled` after their checks): the first line of every `parseUpdate`. */
export declare function isVerified(update: unknown): update is VerifiedUpdate;
/** The default reading of a verified webhook body: UTF-8 (strict), then JSON. Throws when it is neither (`Connector.decodeBody` implementations call it for the routes that are plain JSON). */
export declare function decodeJsonBody(rawBody: Uint8Array): unknown;
/** The value of a header (names are compared lower-cased). */
export declare function headerOf(request: WebhookRequest, name: string): string | undefined;
/**
 * Two strings compared in constant time, length included: both are first reduced to an HMAC under a per-process
 * random key, so the comparison always runs over 32 bytes and a length difference is not answered early.
 */
export declare function constantTimeEqual(a: string | undefined, b: string | undefined): boolean;
export type SignatureEncoding = 'hex' | 'base64' | 'base64url';
/** An HMAC signature of a body (Slack `v0=`, WhatsApp `sha256=`, the generic webhook). */
export interface HmacSignatureCheck {
    readonly secret: Uint8Array | string;
    readonly message: Uint8Array | string;
    /** The signature as received (with its prefix, if any); absent = refused. */
    readonly signature: string | undefined;
    readonly algorithm?: 'sha256' | 'sha1';
    readonly encoding?: SignatureEncoding;
    /** A prefix the channel puts before the digest (`sha256=`, `v0=`). */
    readonly prefix?: string;
}
/** The HMAC of `message`, encoded, with its prefix: the expected signature. */
export declare function hmacSignature(check: Omit<HmacSignatureCheck, 'signature'>): string;
/** True when the received signature is the expected one (constant time). */
export declare function verifyHmacSignature(check: HmacSignatureCheck): boolean;
/** An Ed25519 signature (Discord interactions): `publicKey` 32 raw bytes in hex, `signature` 64 bytes in hex. */
export declare function verifyEd25519(publicKeyHex: string, message: Uint8Array | string, signatureHex: string | undefined): boolean;
/** A signed timestamp (seconds) within `windowMs` of now (Slack: 5 minutes): replay protection. */
export declare function withinReplayWindow(timestampSeconds: string | undefined, nowMs: number, windowMs?: number): boolean;
export {};
