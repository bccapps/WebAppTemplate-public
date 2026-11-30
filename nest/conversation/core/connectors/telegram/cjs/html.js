"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
Object.defineProperty(exports, "sanitizeTelegramHtml", { enumerable: true, get: function () { return sanitizeTelegramHtml; } });
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// The HTML of an outgoing `parse_mode: HTML` message. The core's html chunks are already escaped and use a handful of
// tags; this lets through ONLY the tags Telegram's Bot API supports (`b strong i em u ins s strike del code pre
// blockquote tg-spoiler`, `a href` to https / mailto; <https://core.telegram.org/bots/api#html-style>), whatever the plan
// says: any other tag, an attribute or a stray `<` is written out as literal text, never dropped and never kept, and what
// stays open is closed (an unclosed tag is a Bot API 400 `can't find end tag`). Same shape as the e-mail connector's filter
// (`connectors/ts/email/src/html.ts`), with Telegram's tag set and without the `rel` attribute Telegram does not take.
const TAGS = new Set(['b', 'strong', 'i', 'em', 'u', 'ins', 's', 'strike', 'del', 'code', 'pre', 'blockquote', 'tg-spoiler']);
const TOKEN = /<[^<>]*>|[^<]+|</g;
const TAG = /^<(\/?)([A-Za-z][A-Za-z0-9-]*)(\s[^<>]*)?>$/;
const HREF_ONLY = /^\s+href="((?:https:\/\/|mailto:)[^"<>\s]{1,2000})"\s*$/;
const MAX_DEPTH = 32;
function escapeMarkup(text) {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function openTag(name, attrs, open) {
    if (open.length >= MAX_DEPTH)
        return null;
    if (TAGS.has(name) && attrs === undefined) {
        open.push(name);
        return `<${name}>`;
    }
    const href = name === 'a' && !open.includes('a') && attrs !== undefined ? HREF_ONLY.exec(attrs) : null;
    if (href === null)
        return null;
    open.push('a');
    return `<a href="${href[1] ?? ''}">`;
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
        return escapeMarkup(token);
    const [, closing, rawName = '', attrs] = tag;
    const name = rawName.toLowerCase();
    const rendered = closing === '/' ? closeTag(name, attrs, open) : openTag(name, attrs, open);
    return rendered ?? escapeMarkup(token);
}
/** The Telegram-supported subset of `html`, tags balanced. Text nodes pass as they are (the core escaped them); the core's own html passes UNCHANGED. */
function sanitizeTelegramHtml(html) {
    const open = [];
    const out = [...html.matchAll(TOKEN)].map(([token]) => renderToken(token, open));
    while (open.length > 0)
        out.push(`</${open.pop() ?? ''}>`);
    return out.join('');
}
