export declare const LEGACY_PREFIX = "ix:";
/** The parts of a well-formed `ix:` callback. */
export interface LegacyCallback {
    readonly cardKey: string;
    readonly index: number;
    readonly mac: string;
}
/** True for data in the legacy format's namespace (well-formed or not): the host routes by prefix. */
export declare function isLegacyData(data: string): boolean;
/** The parts of a well-formed `ix:` callback, or null. */
export declare function parseLegacyCallback(data: string): LegacyCallback | null;
/** The key length vx-public derives (`InteractionKeyService.callbackKey()`: HKDF-SHA256, 32 bytes); a shorter key is refused. */
export declare const LEGACY_KEY_BYTES = 32;
/** What the host sets for the migration: the vx-public callback key, the vx-public `botRef` (`u<userId>` / `telegram`), the cutoff. */
export interface LegacyPolicy {
    /** The vx-public callback key, `LEGACY_KEY_BYTES` (32) bytes at least: an empty or short key lets anyone forge a press. */
    readonly key: Uint8Array;
    readonly botRef: string;
    /** Host ms at which every `ix:` press stops being accepted (a few weeks after the switch). */
    readonly acceptUntilMs: number;
}
export type LegacyRefusal = 'MALFORMED' | 'BAD_MAC' | 'EXPIRED';
export type LegacyVerdict = {
    readonly ok: true;
    readonly cardKey: string;
    readonly index: number;
} | {
    readonly ok: false;
    readonly code: LegacyRefusal;
};
/** A policy a press may be judged by; throws (a setup error, never at run time) on a key shorter than vx-public's or an empty `botRef`. */
export declare function checkedLegacyPolicy(policy: LegacyPolicy): LegacyPolicy;
/** The legacy verifier of one policy: the policy is checked ONCE, at construction. */
export declare class LegacyVerifier {
    #private;
    constructor(policy: LegacyPolicy);
    verify(data: string, nowMs: number): LegacyVerdict;
}
/** `new LegacyVerifier(policy).verify(data, nowMs)` in one call: throws on a bad policy, otherwise never. */
export declare function verifyLegacyPress(policy: LegacyPolicy, data: string, nowMs: number): LegacyVerdict;
