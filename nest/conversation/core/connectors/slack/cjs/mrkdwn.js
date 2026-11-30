"use strict";
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// Slack's `mrkdwn`: what goes out and what comes in. Slack reads three characters as control (`&`, `<`, `>`) and builds
// every active construct from an angle-bracket token: `<@U123>` (mention), `<!channel>` / `<!here>` / `<!everyone>` /
// `<!subteam^S1>` (broadcast and group), `<#C123>` (channel), `<https://…|label>` (link). So a text that reaches Slack must
// never carry an angle token the connector did not mean. Outgoing: a plan's `mrkdwn` chunks are already escaped by the core
// (user `<` is `&lt;`) and hold only links the projection wrote; this keeps a link `<http(s)://…|label>` / `<mailto:…|label>`
// of the strict form and writes every other `<…>` token as text (`&lt;…&gt;`), so a hand-written plan or a missed escape can
// never ping `@channel` or mention a person. Plain text (a block's fields, a notice, an acknowledge text) is escaped whole.
// Bare `@here` / `@channel` / `@everyone` are no token, and `parse: 'none'` plus `link_names: false` already stop Slack from reading them; as a
// second line they are written `@` + U+200D (zero-width joiner) + the word, invisible to a reader but never a keyword, in plain-escaped
// text and in the text between a mrkdwn plan's tokens (a link label stays as written: Slack never broadcasts from a label).
// Incoming: the text of a message, decoded to what a person read (mentions, links and entities written out).
Object.defineProperty(exports, "__esModule", { value: true });
Object.defineProperty(exports, "escapePlain", { enumerable: true, get: function () { return escapePlain; } });
Object.defineProperty(exports, "sanitizeMrkdwn", { enumerable: true, get: function () { return sanitizeMrkdwn; } });
Object.defineProperty(exports, "safeUrl", { enumerable: true, get: function () { return safeUrl; } });
Object.defineProperty(exports, "cutSafe", { enumerable: true, get: function () { return cutSafe; } });
Object.defineProperty(exports, "decodeInbound", { enumerable: true, get: function () { return decodeInbound; } });
Object.defineProperty(exports, "boundCodePoints", { enumerable: true, get: function () { return boundCodePoints; } });
const TOKEN = /<[^<>]*>|[^<]+|</g;
const LINK_TOKEN = /^<((?:https?:\/\/|mailto:)[^\s<>|"\\]{1,2000})(?:\|([^<>|]{0,500}))?>$/;
const BROADCAST_WORD = /@(here|channel|everyone)\b/gi;
const SAFE_URL = /^https?:\/\/[^\s<>|"\\]{1,2000}$/;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g;
/** A bare `@here` / `@channel` / `@everyone` with a zero-width joiner after the `@`: the keyword is no longer one, the text reads the same. */
function defuseBroadcasts(text) {
    return text.replace(BROADCAST_WORD, '@\u200D$1');
}
/** `&`, `<` and `>` written as Slack's entities, bare broadcast words defused: plain text made safe for a message or a mrkdwn field. */
function escapePlain(text) {
    return defuseBroadcasts(text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'));
}
function escapeAngles(token) {
    return token.replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
/**
 * The mrkdwn of a plan, with every angle token that is not a plain http(s) / mailto link written out as text. Text between
 * tokens passes as it is (the core escaped it). A link keeps its exact form, nothing else is ever a Slack control token.
 */
function sanitizeMrkdwn(text) {
    return [...text.matchAll(TOKEN)].map(([token]) => (token.startsWith('<') ? (LINK_TOKEN.test(token) ? token : escapeAngles(token)) : defuseBroadcasts(token))).join('');
}
/** The address when it is a plain http(s) URL a Slack link may carry (no blank, `<`, `>`, `|`, quote or backslash), else null. */
function safeUrl(url) {
    return url !== undefined && SAFE_URL.test(url) ? url : null;
}
/** `text` cut to `max` UTF-16 units, never inside a surrogate pair, an entity (`&amp;`) or an angle token; the last unit is `…`. */
function cutSafe(text, max) {
    if (text.length <= max)
        return text;
    let end = max - 1;
    if (/[\uD800-\uDBFF]/.test(text.charAt(end - 1)))
        end -= 1;
    const open = text.lastIndexOf('<', end - 1);
    if (open > text.lastIndexOf('>', end - 1))
        end = open;
    const amp = text.lastIndexOf('&', end - 1);
    if (amp >= 0 && amp > text.lastIndexOf(';', end - 1) && end - amp <= 6)
        end = amp;
    return `${text.slice(0, end).trimEnd()}…`;
}
const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>' };
/** `target|label` split at the first bar. */
function splitToken(inner) {
    const bar = inner.indexOf('|');
    return bar < 0 ? [inner, undefined] : [inner.slice(0, bar), inner.slice(bar + 1)];
}
function writtenOut(token) {
    const [target, label] = splitToken(token.slice(1, -1));
    if (target.startsWith('@'))
        return `@${label ?? target.slice(1)}`;
    if (target.startsWith('#'))
        return `#${label ?? target.slice(1)}`;
    if (target.startsWith('!'))
        return label ?? `@${target.slice(1).split('^')[0] ?? ''}`;
    return label === undefined || label === '' || label === target ? target : `${label} (${target})`;
}
/**
 * What a person read in a Slack message: mentions, channels, broadcasts and links written out (`<@U1>` → `@U1`,
 * `<!here>` → `@here`, `<https://x|label>` → `label (https://x)`), then the three entities decoded, in that order (a literal
 * `&lt;@U1&gt;` stays the text `<@U1>`), control characters dropped, blank lines kept, trimmed.
 */
function decodeInbound(text) {
    const written = [...text.matchAll(TOKEN)].map(([token]) => (token.startsWith('<') && token.endsWith('>') && token.length > 2 ? writtenOut(token) : token)).join('');
    return written.replace(/&(?:amp|lt|gt);/g, (entity) => ENTITIES[entity] ?? entity).replace(/\r\n?/g, '\n').replace(CONTROL_CHARS, '').trim();
}
/** `text` cut to `max` code points (the last becomes `…`). */
function boundCodePoints(text, max) {
    const points = [...text];
    return points.length <= max ? text : `${points.slice(0, max - 1).join('')}…`;
}
