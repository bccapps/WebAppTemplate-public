"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
Object.defineProperty(exports, "neutraliseRoomPing", { enumerable: true, get: function () { return neutraliseRoomPing; } });
Object.defineProperty(exports, "escapeHtml", { enumerable: true, get: function () { return escapeHtml; } });
Object.defineProperty(exports, "isAllowedHref", { enumerable: true, get: function () { return isAllowedHref; } });
Object.defineProperty(exports, "sanitizeMatrixHtml", { enumerable: true, get: function () { return sanitizeMatrixHtml; } });
Object.defineProperty(exports, "decodeEntities", { enumerable: true, get: function () { return decodeEntities; } });
Object.defineProperty(exports, "htmlToPlain", { enumerable: true, get: function () { return htmlToPlain; } });
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// The body of an outgoing `m.room.message`: `formatted_body` (`format: org.matrix.custom.html`) reduced to a strict allow-list,
// and the plain `body` every client can show. The core's html chunks are escaped and use a handful of tags; this lets through
// ONLY `b strong i em u s del strike code pre blockquote p br ul ol li` without attributes, and `a href` to an http(s) URL that
// is not a permalink (a permalink to a user or a room is what clients draw as a mention « pill »: any host that parses to
// `matrix.to` or one of its subdomains, however written — user info, trailing dot, case, escapes —, and an Element permalink
// fragment `#/user/@…` or `#/@…`). Any other tag is written out as literal text (never dropped silently, never kept); a link
// that is not allowed loses its tag and keeps its label, followed by the address in brackets. What stays open is closed.
// `@room` (the legacy room-wide ping, matched by the `.m.rule.roomnotif` push rule on `body`) is broken by a word joiner
// wherever user text could form it, entities decoded first; the real guard is the empty `m.mentions` every send carries
// (intentional mentions, spec v1.7: no user, no room is pinged).
const TAGS = new Set(['b', 'strong', 'i', 'em', 'u', 's', 'del', 'strike', 'code', 'pre', 'blockquote', 'p', 'ul', 'ol', 'li']);
const BREAKS = new Set(['p', 'pre', 'blockquote', 'li', 'ul', 'ol']);
const TOKEN = /<[^<>]*>|[^<]+|</g;
const TAG = /^<(\/?)([A-Za-z][A-Za-z0-9-]*)(\s[^<>]*)?>$/;
const BR = /^<br\s*\/?>$/i;
const HREF_ONLY = /^\s+href="([^"<>\s]{1,2000})"\s*$/;
const HTTP_URL = /^https?:\/\/[^\s"<>]+$/i;
const PERMALINK_FRAGMENT = /^#\/(?:user\/)?@/i;
const ROOM_PING = /@(room)(?![A-Za-z0-9_])/gi;
const MAX_DEPTH = 32;
const WORD_JOINER = '\u2060';
const ESCAPED_UNIT = /&(?:#\d{1,7}|#x[0-9a-f]{1,6}|lt|gt|quot|apos|nbsp|amp);|[\s\S]/gi;
/** `@room` with a word joiner after the `@`: shown the same, matched by no push rule, never a room-wide ping. */
function neutraliseRoomPing(text) {
    return text.replace(ROOM_PING, '@⁠$1');
}
function escapeHtml(text) {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
/** True for the address of a permalink clients draw as a pill: a `matrix.to` host (or subdomain), or an Element `#/user/@…` / `#/@…` fragment. */
function isPermalink(address) {
    try {
        const url = new URL(address);
        const host = url.hostname.replace(/\.$/, '').toLowerCase();
        return host === 'matrix.to' || host.endsWith('.matrix.to') || PERMALINK_FRAGMENT.test(safeDecode(url.hash));
    }
    catch {
        return true;
    }
}
function safeDecode(text) {
    try {
        return decodeURIComponent(text);
    }
    catch {
        return text;
    }
}
/** True for a link this connector keeps as a link: http(s) that parses, and is not a permalink (an address that does not parse is refused). */
function isAllowedHref(href) {
    const decoded = decodeEntities(href);
    return HTTP_URL.test(decoded) && !isPermalink(decoded);
}
/**
 * Text of html with `@room` broken even when it is written with entities (`&#64;room`, `@ro&#111;m`): the text is read unit by
 * unit (a character or one entity), decoded, and a word joiner is written after the unit that is the `@` of each `@room`. The
 * rest of the text stays byte for byte as it was (no entity is decoded in the output).
 */
function neutraliseEscaped(text) {
    const units = text.match(ESCAPED_UNIT) ?? [];
    const chars = units.map((unit) => (unit.length > 1 ? decodeEntities(unit) : unit));
    const ats = new Set([...chars.join('').matchAll(ROOM_PING)].map((match) => match.index));
    if (ats.size === 0)
        return text;
    let offset = 0;
    return units.map((unit, index) => {
        const joined = ats.has(offset) ? `${unit}${WORD_JOINER}` : unit;
        offset += chars[index]?.length ?? 0;
        return joined;
    }).join('');
}
function openTag(name, attrs, walk) {
    if (walk.open.length >= MAX_DEPTH)
        return null;
    if (TAGS.has(name) && attrs === undefined) {
        walk.open.push(name);
        return `<${name}>`;
    }
    const href = name === 'a' && !walk.open.includes('a') && attrs !== undefined ? HREF_ONLY.exec(attrs)?.[1] : undefined;
    if (href === undefined)
        return null;
    walk.open.push('a');
    walk.links.push(isAllowedHref(href) ? null : href);
    return isAllowedHref(href) ? `<a href="${href}">` : '';
}
/** `</a>` of a dropped link: the address in brackets (unless the label already says it). */
function closeLink(walk, label) {
    const dropped = walk.links.pop();
    if (dropped === undefined || dropped === null)
        return '</a>';
    const shown = dropped.replace(/^mailto:/i, '');
    return decodeEntities(label).trim() === decodeEntities(shown) ? '' : ` (${neutraliseRoomPing(shown)})`;
}
function closeTag(name, attrs, walk, label) {
    if (attrs !== undefined || !walk.open.includes(name))
        return null;
    const closed = [];
    for (let top = walk.open.pop(); top !== undefined; top = walk.open.pop()) {
        closed.push(top === 'a' ? closeLink(walk, label) : `</${top}>`);
        if (top === name)
            break;
    }
    return closed.join('');
}
function renderTag(token, walk, label) {
    if (BR.test(token))
        return '<br>';
    const tag = TAG.exec(token);
    if (tag === null)
        return escapeHtml(token);
    const [, closing, rawName = '', attrs] = tag;
    const name = rawName.toLowerCase();
    const rendered = closing === '/' ? closeTag(name, attrs, walk, label) : openTag(name, attrs, walk);
    return rendered ?? escapeHtml(token);
}
/**
 * The allowed subset of `html`, tags balanced, `@room` broken in text. Text passes as it is (the core escaped it); a stray `<`
 * or `>` in text is escaped. The core's own html passes unchanged except for its non-http(s) links (`mailto:`).
 */
function sanitizeMatrixHtml(html) {
    const walk = { open: [], links: [] };
    const out = [];
    let label = '';
    for (const [token] of html.matchAll(TOKEN)) {
        if (token.startsWith('<') && token.length > 1) {
            out.push(renderTag(token, walk, label));
            label = '';
        }
        else {
            const text = token === '<' ? '&lt;' : neutraliseEscaped(token.replace(/>/g, '&gt;'));
            out.push(text);
            label += text;
        }
    }
    while (walk.open.length > 0)
        out.push(walk.open.at(-1) === 'a' ? closeTag('a', undefined, walk, label) ?? '' : `</${walk.open.pop() ?? ''}>`);
    return out.join('');
}
const ENTITIES = { lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
/** The text of escaped html: named entities above, numeric ones, `&amp;` last (so `&amp;lt;` stays `&lt;`). */
function decodeEntities(text) {
    return text
        .replace(/&#(\d{1,7});/g, (whole, digits) => codePoint(Number(digits)) ?? whole)
        .replace(/&#x([0-9a-f]{1,6});/gi, (whole, hex) => codePoint(Number.parseInt(hex, 16)) ?? whole)
        .replace(/&(lt|gt|quot|apos|nbsp);/g, (_whole, name) => ENTITIES[name] ?? '')
        .replace(/&amp;/g, '&');
}
function codePoint(value) {
    return Number.isInteger(value) && value > 0 && value <= 0x10ffff && (value < 0xd800 || value > 0xdfff) ? String.fromCodePoint(value) : null;
}
/** One token of SANITISED html as plain text; a link's address is added at its end unless the label already says it. */
function plainToken(token, links, parts) {
    if (!token.startsWith('<') || token.length === 1)
        return token;
    if (BR.test(token))
        return '\n';
    const tag = TAG.exec(token);
    const name = tag?.[2]?.toLowerCase() ?? '';
    const closing = tag?.[1] === '/';
    if (name === 'a' && !closing)
        links.push({ href: HREF_ONLY.exec(tag?.[3] ?? '')?.[1] ?? '', from: parts.length });
    if (name === 'a')
        return closing ? linkEnd(links.pop(), parts) : '';
    if (name === 'li' && !closing)
        return '- ';
    return closing && BREAKS.has(name) ? '\n' : '';
}
function linkEnd(link, parts) {
    if (link === undefined)
        return '';
    const label = decodeEntities(parts.slice(link.from).join('')).trim();
    return label === decodeEntities(link.href) ? '' : ` (${link.href})`;
}
/** The plain `body` of sanitised html: tags gone, breaks as new lines, a link as `label (address)`, entities decoded, `@room` broken. */
function htmlToPlain(sanitised) {
    const links = [];
    const parts = [];
    for (const [token] of sanitised.matchAll(TOKEN))
        parts.push(plainToken(token, links, parts));
    return neutraliseRoomPing(decodeEntities(parts.join('')).replace(/\n{3,}/g, '\n\n').trim());
}
