/** `@room` with a word joiner after the `@`: shown the same, matched by no push rule, never a room-wide ping. */
export declare function neutraliseRoomPing(text: string): string;
export declare function escapeHtml(text: string): string;
/** True for a link this connector keeps as a link: http(s) that parses, and is not a permalink (an address that does not parse is refused). */
export declare function isAllowedHref(href: string): boolean;
/**
 * The allowed subset of `html`, tags balanced, `@room` broken in text. Text passes as it is (the core escaped it); a stray `<`
 * or `>` in text is escaped. The core's own html passes unchanged except for its non-http(s) links (`mailto:`).
 */
export declare function sanitizeMatrixHtml(html: string): string;
/** The text of escaped html: named entities above, numeric ones, `&amp;` last (so `&amp;lt;` stays `&lt;`). */
export declare function decodeEntities(text: string): string;
/** The plain `body` of sanitised html: tags gone, breaks as new lines, a link as `label (address)`, entities decoded, `@room` broken. */
export declare function htmlToPlain(sanitised: string): string;
