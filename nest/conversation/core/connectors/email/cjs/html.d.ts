/** Text for an HTML text node or attribute value. */
export declare function escapeHtml(text: string): string;
/** The allow-listed subset of `html`, tags balanced (what stays open is closed at the end). Text nodes are passed as they are: the core escaped them. */
export declare function sanitizeHtml(html: string): string;
/** A plain-text alternative of sanitized html: tags removed, entities decoded, a link written `label (url)`. */
export declare function htmlToText(html: string): string;
