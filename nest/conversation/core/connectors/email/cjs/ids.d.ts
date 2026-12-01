/** Fixed HKDF labels (docs/connectors.md §4: never a hand-written string; a changed label breaks every link and Message-ID already sent). */
export declare const HKDF_LABEL_EMAIL_LINKS = "email.links";
export declare const HKDF_LABEL_EMAIL_MESSAGE_IDS = "email.messageIds";
/** The two purpose keys of the e-mail connector, derived from the host's master secret. */
export interface EmailKeys {
    readonly links: Uint8Array;
    readonly messageIds: Uint8Array;
}
export declare function emailKeys(master: Uint8Array): EmailKeys;
/** True for a lower-case DNS name of two labels or more (the Message-ID domain; no IP literal, no underscore). */
export declare function isMailDomain(domain: string): boolean;
/** A mailbox as `addr-spec` (`name@example.org`): the address as written, and its lower-case form (what refs are keyed on). */
export interface Mailbox {
    readonly address: string;
    readonly normalized: string;
}
/**
 * The ONE mailbox of a bare address or of `Name <addr>`; null unless the value holds exactly one. Quoted display names set
 * aside, there must be a single `<…>` with no `@`, `,` or unpaired quote outside it, or no angle bracket at all (a bare
 * address). A list (`<a@evil.example>, <b@victim.example>`) is refused, never read as one of its addresses: the `From`
 * the relay judged (DMARC) might not be the mailbox the host acts on (RB3 C9.1). No IDN, no group, no list, no comment.
 */
export declare function mailboxOf(value: unknown): Mailbox | null;
/** The lower-case domain of a mailbox (after its last `@`): the domain a DMARC verdict must have been judged on. */
export declare function mailboxDomain(mailbox: Mailbox): string;
/** A Message-ID without its angle brackets (`local@domain`), or null when it is not a well-formed one (header injection included). */
export declare function bareMessageId(value: unknown): string | null;
/**
 * The Message-ID of a delivery: `vcc.<32 hex>@<domain>`, the same for the same (instance, delivery key) (a retry sends the
 * same id, so a duplicate is recognisable), unguessable without the key (a reply's `In-Reply-To` is a hint only the host
 * resolves, but a forged one costs the key). Contains neither the key nor an address.
 */
export declare function mintMessageId(key: Uint8Array, domain: string, instance: string, deliveryKey: string): string;
/** True for a Message-ID this connector minted for `domain` (the only `In-Reply-To` it turns into a thread hint). */
export declare function isOwnMessageId(id: string, domain: string): boolean;
/** `text` on one line, control characters (CR, LF, NUL, U+2028 / U+2029, bidi overrides included) gone, runs of blanks folded, cut to `max` characters. */
export declare function singleLine(text: string, max: number): string;
