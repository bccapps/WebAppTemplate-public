"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
Object.defineProperty(exports, "escapeHtml", { enumerable: true, get: function () { return escapeHtml; } });
Object.defineProperty(exports, "sanitizeHtml", { enumerable: true, get: function () { return sanitizeHtml; } });
Object.defineProperty(exports, "htmlToText", { enumerable: true, get: function () { return htmlToText; } });
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// The HTML of an e-mail. The core's html chunks are already escaped and use a handful of tags (`b i s u code pre
// blockquote`, `a href` to https / mailto); this module lets through ONLY that, whatever the plan says: any other tag
// (script, img, style, an attribute, an `on…` handler, a `javascript:` link) is written out as literal text, never
// dropped silently and never kept. Everything the connector adds itself (the signed links, the footer of the host) goes
// through the same filter, so no part of an e-mail it sends can carry active content.
const PLAIN_TAGS = new Set(['b', 'i', 'u', 's', 'em', 'strong', 'code', 'pre', 'blockquote']);
const TOKEN = /<[^<>]*>|[^<]+|</g;
const TAG = /^<(\/?)([A-Za-z][A-Za-z0-9]*)(\s[^<>]*)?>$/;
const HREF_ONLY = /^\s+href="((?:https:\/\/|mailto:)[^"<>\s]{1,2000})"\s*$/;
const MAX_DEPTH = 32;
/** Text for an HTML text node or attribute value. */
function escapeHtml(text) {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function openTag(name, attrs, open) {
    if (open.length >= MAX_DEPTH)
        return null;
    if (PLAIN_TAGS.has(name) && attrs === undefined) {
        open.push(name);
        return `<${name}>`;
    }
    const href = name === 'a' && !open.includes('a') && attrs !== undefined ? HREF_ONLY.exec(attrs) : null;
    if (href === null)
        return null;
    open.push('a');
    return `<a href="${href[1] ?? ''}" rel="noopener noreferrer">`;
}
function closeTag(name, attrs, open) {
    if (attrs !== undefined || !open.includes(name))
        return null;
    const closed = [];
    for (let top = open.pop(); top !== undefined; top = open.pop()) {
        closed.push(`</${top}>`);
        if (top === name)
            break;
    }
    return closed.join('');
}
function renderToken(token, open) {
    if (!token.startsWith('<'))
        return token;
    const tag = TAG.exec(token);
    if (tag === null)
        return escapeHtml(token);
    const [, closing, rawName = '', attrs] = tag;
    const name = rawName.toLowerCase();
    const rendered = closing === '/' ? closeTag(name, attrs, open) : openTag(name, attrs, open);
    return rendered ?? escapeHtml(token);
}
/** The allow-listed subset of `html`, tags balanced (what stays open is closed at the end). Text nodes are passed as they are: the core escaped them. */
function sanitizeHtml(html) {
    const open = [];
    const out = [...html.matchAll(TOKEN)].map(([token]) => renderToken(token, open));
    while (open.length > 0)
        out.push(`</${open.pop() ?? ''}>`);
    return out.join('');
}
const ENTITIES = [[/&lt;/g, '<'], [/&gt;/g, '>'], [/&quot;/g, '"'], [/&#39;/g, "'"], [/&amp;/g, '&']];
/** A plain-text alternative of sanitized html: tags removed, entities decoded, a link written `label (url)`. */
function htmlToText(html) {
    const linked = html.replace(/<a href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g, (_all, href, label) => `${label} (${href})`);
    const bare = linked.replace(/<[^<>]*>/g, '');
    return ENTITIES.reduce((text, [pattern, char]) => text.replace(pattern, char), bare);
}
