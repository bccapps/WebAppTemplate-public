/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/** How far a marker looks for its closing partner (the core's own bound: `docs/projection.md` §5). */
const SCOPE = 500;
const ESCAPABLE = new Set('\\`*_{}[]()#+-.!|~<>"&:'.split(''));
const SAFE_LINK = /^(?:https?:\/\/|mailto:)\S+$/i;
const WORD = /[\p{L}\p{N}_]/u;
const isSpace = (ch) => ch === undefined || /\s/.test(ch);
const isWord = (ch) => ch !== undefined && WORD.test(ch);
function flush(cur) {
    if (cur.buf === '')
        return;
    cur.out.push({ t: 'text', v: cur.buf });
    cur.buf = '';
}
/** Index of the next unescaped `marker` after `from` that satisfies `closes`, within `SCOPE`; -1 when none. */
function findClose(src, from, marker, closes) {
    const end = Math.min(src.length, from + SCOPE);
    for (let j = from; j < end; j += 1) {
        if (src[j] === '\\') {
            j += 1;
        }
        else if (src.startsWith(marker, j) && closes(j)) {
            return j;
        }
    }
    return -1;
}
function codeSpan(cur) {
    const { src, i } = cur;
    let run = 0;
    while (src[i + run] === '`')
        run += 1;
    const fence = '`'.repeat(run);
    const end = Math.min(src.length, i + run + SCOPE);
    for (let j = i + run; j < end; j += 1) {
        if (src.startsWith(fence, j) && src[j + run] !== '`') {
            flush(cur);
            cur.out.push({ t: 'code', v: src.slice(i + run, j) });
            cur.i = j + run;
            return true;
        }
    }
    cur.buf += fence;
    cur.i += run;
    return true;
}
function strongOrDel(cur, marker) {
    const { src, i } = cur;
    if (isSpace(src[i + 2]) || (marker === '__' && isWord(src[i - 1])))
        return false;
    const closes = (at) => !isSpace(src[at - 1]) && (marker !== '__' || !isWord(src[at + 2]));
    const close = findClose(src, i + 2, marker, closes);
    if (close < 0)
        return false;
    flush(cur);
    const inner = parseInline(src.slice(i + 2, close));
    cur.out.push(marker === '~~' ? { t: 'del', c: inner } : { t: 'strong', c: inner });
    cur.i = close + 2;
    return true;
}
function emphasis(cur, marker) {
    const { src, i } = cur;
    if (isSpace(src[i + 1]) || (marker === '_' && isWord(src[i - 1])))
        return false;
    const closes = (at) => {
        if (isSpace(src[at - 1]) || src[at - 1] === marker || src[at + 1] === marker)
            return false;
        return marker === '*' || !isWord(src[at + 1]);
    };
    const close = findClose(src, i + 1, marker, closes);
    if (close < 0)
        return false;
    flush(cur);
    cur.out.push({ t: 'em', c: parseInline(src.slice(i + 1, close)) });
    cur.i = close + 1;
    return true;
}
function labelEnd(src, from) {
    let depth = 0;
    const end = Math.min(src.length, from + SCOPE);
    for (let j = from; j < end; j += 1) {
        const ch = src[j];
        if (ch === '\\')
            j += 1;
        else if (ch === '[')
            depth += 1;
        else if (ch === ']') {
            if (depth === 0)
                return j;
            depth -= 1;
        }
    }
    return -1;
}
/** Index of the `)` that closes a link target (parentheses inside it must balance); -1 when there is none or the target holds a space. */
function targetEnd(src, from) {
    let depth = 0;
    const end = Math.min(src.length, from + SCOPE);
    for (let j = from; j < end; j += 1) {
        const ch = src[j];
        if (/\s/.test(ch))
            return -1;
        if (ch === '(')
            depth += 1;
        else if (ch === ')') {
            if (depth === 0)
                return j;
            depth -= 1;
        }
    }
    return -1;
}
/** `[label](target)`: a link only for http, https and mailto; any other target keeps the label (and a relative path). */
function link(cur) {
    const { src, i } = cur;
    const close = labelEnd(src, i + 1);
    if (close < 0 || src[close + 1] !== '(')
        return false;
    const stop = targetEnd(src, close + 2);
    if (stop < 0)
        return false;
    const target = src.slice(close + 2, stop);
    flush(cur);
    const label = parseInline(src.slice(i + 1, close));
    if (SAFE_LINK.test(target))
        cur.out.push({ t: 'link', href: target, c: label });
    else
        cur.out.push(...label, ...(target.startsWith('/') ? [{ t: 'text', v: ` (${target})` }] : []));
    cur.i = stop + 1;
    return true;
}
/** A doubled marker that finds no partner stays literal as a pair, so its second character never opens an emphasis. */
function pair(cur, marker) {
    if (!strongOrDel(cur, marker)) {
        cur.buf += marker;
        cur.i += 2;
    }
    return true;
}
function step(cur) {
    const { src, i } = cur;
    const ch = src[i];
    if (ch === '`')
        return codeSpan(cur);
    if (ch === '[')
        return link(cur);
    if (src.startsWith('**', i))
        return pair(cur, '**');
    if (src.startsWith('~~', i))
        return pair(cur, '~~');
    if (src.startsWith('__', i))
        return pair(cur, '__');
    if (ch === '*' || ch === '_')
        return emphasis(cur, ch);
    return false;
}
/** Parses the inline markdown of the core's `md` markup into the allow-listed nodes: never HTML, never an automatic link. */
export function parseInline(src) {
    const cur = { src, i: 0, out: [], buf: '' };
    while (cur.i < src.length) {
        const ch = src[cur.i];
        const next = src[cur.i + 1];
        if (ch === '\\' && next !== undefined && ESCAPABLE.has(next)) {
            cur.buf += next;
            cur.i += 2;
        }
        else if (!step(cur)) {
            cur.buf += ch;
            cur.i += 1;
        }
    }
    flush(cur);
    return cur.out;
}
