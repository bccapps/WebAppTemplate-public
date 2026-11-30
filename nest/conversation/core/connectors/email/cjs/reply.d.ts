/** Characters of a reply kept (UTF-16 units): what follows is cut before anything is parsed. */
export declare const INBOUND_MAX_CHARS: number;
/** `raw` cut to `INBOUND_MAX_CHARS`, line ends folded to LF, control and bidi characters gone. Linear. */
export declare function boundMailText(raw: string): string;
/** The new text of a reply e-mail (empty when the person wrote nothing above the history). */
export declare function stripQuotedReply(raw: string): string;
