export type LinkRefusal = 'LINK_MALFORMED' | 'LINK_BAD_BASE' | 'LINK_BAD_SIGNATURE';
export type LinkVerdict = {
    readonly ok: true;
    readonly data: string;
} | {
    readonly ok: false;
    readonly code: LinkRefusal;
};
/**
 * The injected port. `linkFor` turns a signed button payload into the URL of the host app (null when it cannot: the
 * delivery then fails rather than sending a dead link); `verify` is what the host's link route calls first.
 */
export interface LinkSigner {
    linkFor(data: string): string | null;
    verify(url: string): LinkVerdict;
}
export interface HmacLinkSignerOptions {
    /** `deriveKey(master, HKDF_LABEL_EMAIL_LINKS)` (32 bytes or more): never the button MAC key. */
    readonly key: Uint8Array;
    /** The ONE host-app URL the links point to (`https://app.example.org/c/press`): https, a DNS name, no credentials, query or fragment. */
    readonly baseUrl: string;
}
/** HMAC links over one allow-listed base URL. Throws at construction on a bad key or base URL (a setup error). */
export declare class HmacLinkSigner implements LinkSigner {
    #private;
    constructor(options: HmacLinkSignerOptions);
    linkFor(data: string): string | null;
    verify(url: string): LinkVerdict;
}
