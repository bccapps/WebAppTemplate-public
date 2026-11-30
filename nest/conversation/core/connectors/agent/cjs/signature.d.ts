import type { KeyObject } from 'node:crypto';
export declare const SIGNATURE_SCHEME = "ed25519";
/** Domain separation: a signature made for this scheme is useless for any other use of the same key. */
export declare const SIGNATURE_DOMAIN = "vcc.agent.v1";
export declare const HEADER_PEER = "x-vcc-agent-peer";
export declare const HEADER_TIMESTAMP = "x-vcc-agent-timestamp";
export declare const HEADER_SIGNATURE = "x-vcc-agent-signature";
export declare const HEADER_IDEMPOTENCY = "idempotency-key";
/** How far a signed timestamp may be from the receiver's clock (default 5 minutes, at most 15). */
export declare const DEFAULT_REPLAY_WINDOW_MS = 300000;
export declare const MAX_REPLAY_WINDOW_MS = 900000;
/** Public keys one peer may hold at once (a rotation overlaps two; more is a configuration mistake). */
export declare const MAX_PEER_KEYS = 4;
/** True for a raw Ed25519 public key in hex (32 bytes), the form `PeerEntry.publicKeys` holds. */
export declare function isPublicKeyHex(value: unknown): value is string;
/** The raw public key (hex) of a base64 SPKI DER key, the form AgentHub federation stores (`signPublicKey`). Throws when it is not Ed25519. */
export declare function publicKeyHexFromSpki(spkiBase64: string): string;
/** The raw public key (hex) of an Ed25519 key object (private or public). Throws on another curve. */
export declare function publicKeyHexOf(key: KeyObject): string;
/** A new signing key pair: `privateKey` stays in the host's vault, `publicKeyHex` goes to the peers' directories. */
export declare function generateAgentKeyPair(): {
    readonly privateKey: KeyObject;
    readonly publicKeyHex: string;
};
/** An Ed25519 private key from its base64 PKCS#8 DER form (what AgentHub stores encrypted). Throws on anything else. */
export declare function signingKeyFromPkcs8(pkcs8Base64: string): KeyObject;
/** The exact bytes signed: domain, sender, audience, timestamp (seconds), then the body as received. */
export declare function signedMessage(senderId: string, audience: string, timestamp: string, body: Uint8Array): Buffer;
export interface SignedHeaders {
    readonly timestamp: string;
    readonly signature: string;
}
/** The timestamp and signature headers of a call from `senderId` to `audience` (`agent:<receiver instance>`). */
export declare function signAgentRequest(key: KeyObject, senderId: string, audience: string, timestampSeconds: number, body: string | Uint8Array): SignedHeaders;
export type SignatureRefusal = 'MISSING_SIGNATURE' | 'BAD_SIGNATURE' | 'STALE_TIMESTAMP';
export type SignatureVerdict = {
    readonly ok: true;
} | {
    readonly ok: false;
    readonly code: SignatureRefusal;
};
export interface SignatureCheck {
    /** The sender's public keys (hex), current first. */
    readonly publicKeys: readonly string[];
    readonly senderId: string;
    readonly audience: string;
    readonly timestamp: string | undefined;
    readonly signature: string | undefined;
    /** The EXACT request bytes, before any parsing. */
    readonly body: Uint8Array;
    readonly windowMs: number;
    readonly nowMs: number;
}
/**
 * Receiver-side check, also what a third party's receiver copies. The signature is judged first (any listed key; always
 * `MAX_PEER_KEYS` verifications, the missing ones against a decoy key, so the work does not tell how many keys a peer has), so
 * `STALE_TIMESTAMP` is only ever said of an authentic call; a malformed header is `BAD_SIGNATURE`, an absent one
 * `MISSING_SIGNATURE`. Throws `RangeError` on a window that is not a positive number of ms within the maximum (fail closed).
 */
export declare function verifyAgentSignature(check: SignatureCheck): SignatureVerdict;
