/** The bytes of a base64url string (a trailing `=` or `==` is tolerated, as some stores keep it), or null when it is not canonical base64url. */
export declare function decodeBase64url(value: unknown): Buffer | null;
export declare function encodeBase64url(bytes: Uint8Array): string;
