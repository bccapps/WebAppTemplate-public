/** One key of the keyring: `id` one character `[0-9a-z]` (it travels in every signed payload), `secret` 32+ bytes. */
export interface MacKey {
    readonly id: string;
    readonly secret: Uint8Array;
}
/** A signature: the key that made it and the MAC, base64url. */
export interface MacSignature {
    readonly keyId: string;
    readonly mac: string;
}
/** The port. `verify` accepts a MAC truncated to at least `MIN_MAC_CHARS` (compared over its own length, in constant time). */
export interface MacPort {
    sign(payload: string): MacSignature;
    verify(payload: string, signature: MacSignature): boolean;
}
/** 16 base64url characters = 96 bits: the shortest MAC `verify` accepts. */
export declare const MIN_MAC_CHARS = 16;
/** HMAC-SHA256 over a keyring. Throws at construction on a bad keyring (a setup error, never at run time). */
export declare class HmacMac implements MacPort {
    #private;
    constructor(keys: readonly MacKey[]);
    sign(payload: string): MacSignature;
    verify(payload: string, signature: MacSignature): boolean;
}
/** HMAC-SHA256 of a UTF-8 payload, base64url (43 characters). */
export declare function hmacBase64url(secret: Uint8Array, payload: string): string;
/** The fixed HKDF labels of the three purpose keys (docs/connectors.md §4): the same strings in the host, the docs and the examples. */
export declare const HKDF_LABEL_HANDLES = "handles";
export declare const HKDF_LABEL_REFS = "refs";
/** The label of the button MAC key whose keyring id is `keyId` (`buttons.a`). */
export declare const hkdfLabelButtonMac: (keyId: string) => string;
/**
 * A purpose key derived from one host master secret (HKDF-SHA256, `label` as info): the button MAC keys, the card
 * handle key and the channel-ref key are distinct keys, so one never verifies for another.
 */
export declare function deriveKey(master: Uint8Array, label: string, bytes?: number): Uint8Array;
