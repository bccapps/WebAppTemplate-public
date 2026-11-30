"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.URL_MAX_CHARS = exports.BODY_MAX_CHARS = exports.TITLE_MAX_CHARS = void 0;
Object.defineProperty(exports, "cutChars", { enumerable: true, get: function () { return cutChars; } });
Object.defineProperty(exports, "safeClickUrl", { enumerable: true, get: function () { return safeClickUrl; } });
Object.defineProperty(exports, "notificationOf", { enumerable: true, get: function () { return notificationOf; } });
Object.defineProperty(exports, "redactedNotification", { enumerable: true, get: function () { return redactedNotification; } });
Object.defineProperty(exports, "fitPayload", { enumerable: true, get: function () { return fitPayload; } });
const index_js_1 = require("../../core/cjs/index.js");
exports.TITLE_MAX_CHARS = 120;
exports.BODY_MAX_CHARS = 1000;
exports.URL_MAX_CHARS = 512;
// Controls (C0 without the line feed, DEL, C1), the Unicode line and paragraph separators (U+2028/9), the bidirectional marks,
// overrides and isolates (U+061C, U+200E/F, U+202A-E, U+2066-9) and the invisible spaces (U+200B zero-width space, U+FEFF byte
// order mark). The zero-width joiners (U+200C/D) stay: they hold an emoji sequence together.
const UNWANTED = /[\u0000-\u0009\u000B-\u001F\u007F-\u009F\u061C\u200B\u200E\u200F\u2028\u2029\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const ELLIPSIS = '…';
/** At most `max` code points, the last one `…` when something was cut. */
function cutChars(text, max) {
    if (max <= 0)
        return '';
    const chars = Array.from(text);
    return chars.length <= max ? text : `${chars.slice(0, max - 1).join('')}${ELLIPSIS}`;
}
const clean = (text) => text.replace(UNWANTED, '').replace(/\r\n?/g, '\n');
const oneLine = (text) => clean(text).replace(/\s+/g, ' ').trim();
const lines = (text) => clean(text).split('\n').map((line) => line.replace(/[ \t]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
const fieldLine = (field) => `${oneLine(field.label)}: ${oneLine(field.value)}`;
function summaryParts(block) {
    return { title: block.title, body: [block.body ?? '', ...block.fields.map(fieldLine)], url: block.url };
}
function cardParts(block) {
    return { title: block.title, body: [block.stateLabel ?? '', ...block.fields.map(fieldLine)], url: block.url };
}
/** The sentences the core wrote about how a ticket ended and where it can be answered. */
function closingLines(blocks) {
    return blocks.flatMap((block) => (block.type === 'outcome' || block.type === 'answerOn' ? [block.line ?? ''] : []));
}
function fromBlocks(blocks) {
    const lead = blocks.find((block) => block.type === 'summary' || block.type === 'card');
    if (lead?.type === 'summary' || lead?.type === 'card') {
        const parts = lead.type === 'summary' ? summaryParts(lead) : cardParts(lead);
        return { ...parts, body: [...parts.body, ...closingLines(blocks)] };
    }
    const words = blocks.flatMap((block) => (block.type === 'notice' || block.type === 'text' ? [block.text] : []));
    return words.length === 0 ? undefined : { title: undefined, body: [...words, ...closingLines(blocks)], url: undefined };
}
const PATH_BASE = 'https://app.invalid';
/**
 * A click target the app can open, in its NORMALISED form (what the service worker will see is what was checked): a path of the app
 * (`/…`, not `//`), resolved as a browser would (dot segments, `%2e`) and kept as `pathname + search + hash` (a result that starts
 * with `//` is refused: `/..//host` would become a protocol-relative link); or an absolute `https` URL of the app's own origin when
 * it is declared (its path never starts with `//` either: `https://app//host` is refused; `url.href`: `HTTPS://APP:443/x` and `https:app/x` come back as `https://app/x`; a URL whose scheme is not http(s)
 * has the origin `null`, which no declared origin equals). Anything else is dropped.
 */
function safeClickUrl(candidate, appOrigin) {
    if (candidate === undefined || candidate.length === 0 || candidate.length > exports.URL_MAX_CHARS)
        return undefined;
    if (/[\x00-\x20\x7F-\x9F\\]/.test(candidate))
        return undefined;
    try {
        const normalised = candidate.startsWith('/') ? normalisedPath(candidate, appOrigin) : normalisedAbsolute(candidate, appOrigin);
        return normalised !== undefined && normalised.length <= exports.URL_MAX_CHARS ? normalised : undefined;
    }
    catch {
        return undefined;
    }
}
function normalisedPath(candidate, appOrigin) {
    if (candidate.startsWith('//'))
        return undefined;
    const base = appOrigin ?? PATH_BASE;
    const url = new URL(candidate, base);
    if (url.origin !== new URL(base).origin || url.pathname.startsWith('//'))
        return undefined;
    return `${url.pathname}${url.search}${url.hash}`;
}
function normalisedAbsolute(candidate, appOrigin) {
    const url = new URL(candidate);
    // `https://app//evil.com` is same-origin but its path is protocol-relative once the worker keeps `pathname + search + hash`: refused, as in the path branch.
    return url.origin === appOrigin && url.username === '' && url.password === '' && !url.pathname.startsWith('//') ? url.href : undefined;
}
/** The notification for a plan, or undefined when it has no words to show (buttons or files only). */
function notificationOf(plan, context) {
    const parts = (plan.blocks === undefined ? undefined : fromBlocks(plan.blocks)) ?? { title: undefined, body: plan.chunks, url: undefined };
    const body = cutChars(lines(parts.body.filter((part) => part.trim() !== '').join('\n')), exports.BODY_MAX_CHARS);
    const title = oneLine(parts.title ?? '');
    if (title === '' && body === '')
        return undefined;
    const click = safeClickUrl(parts.url, context.appOrigin);
    return {
        title: cutChars(title === '' ? context.defaultTitle : title, exports.TITLE_MAX_CHARS),
        body,
        ...(click === undefined ? {} : { url: click }),
        tag: context.tag,
    };
}
/**
 * The notification with its title, body and link masked by `redact`. The link is judged AGAIN afterwards (a host redactor may rewrite
 * it into a foreign or unsafe target) and dropped when it no longer passes. The tag is an opaque hash: never redacted.
 */
function redactedNotification(payload, redact, appOrigin) {
    const { tag, url, ...texts } = payload;
    const masked = (0, index_js_1.redactDeep)(texts, redact);
    const click = url === undefined ? undefined : safeClickUrl(redact(url), appOrigin);
    return { ...masked, ...(click === undefined ? {} : { url: click }), tag };
}
/** The payload as UTF-8 JSON that fits `maxBytes`: the body is halved until it does (the title and the link are bounded well below any usable limit). Undefined when even an empty body does not fit. */
function fitPayload(payload, maxBytes) {
    let body = payload.body;
    for (;;) {
        const bytes = Buffer.from(JSON.stringify({ ...payload, body }));
        if (bytes.length <= maxBytes)
            return bytes;
        if (body === '')
            return undefined;
        body = cutChars(body, Math.floor(Array.from(body).length / 2));
    }
}
