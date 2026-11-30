/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import { parseInline } from './inline.js';
const FENCE = /^```/;
const HEADING = /^(#{1,6}) +(.*)$/;
const RULE = /^(?:-{3,}|\*{3,}|_{3,})\s*$/;
const QUOTE = /^>/;
const BULLET = /^[-*+] +(.*)$/;
const ORDERED = /^(\d{1,9})[.)] +(.*)$/;
const NESTED_BULLET = /^\s*[-*+] +(.*)$/;
const NESTED_ORDERED = /^\s*(\d{1,9})[.)] +(.*)$/;
const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
const startsBlock = (line) => FENCE.test(line) || HEADING.test(line) || RULE.test(line) || QUOTE.test(line) || BULLET.test(line);
function splitCells(line) {
    const cells = [];
    let cell = '';
    for (let i = 0; i < line.length; i += 1) {
        const ch = line[i];
        if (ch === '\\' && line[i + 1] === '|') {
            cell += '|';
            i += 1;
        }
        else if (ch === '|') {
            cells.push(cell);
            cell = '';
        }
        else {
            cell += ch;
        }
    }
    cells.push(cell);
    if (cells[0]?.trim() === '')
        cells.shift();
    if (cells.length > 0 && cells[cells.length - 1]?.trim() === '')
        cells.pop();
    return cells.map((c) => c.trim());
}
const isTableStart = (lines, i) => (lines[i] ?? '').includes('|') && TABLE_RULE.test(lines[i + 1] ?? '') && (lines[i + 1] ?? '').includes('-');
function readTable(lines, from) {
    const head = splitCells(lines[from]).map(parseInline);
    let i = from + 2;
    const rows = [];
    while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
        rows.push(splitCells(lines[i]).map(parseInline));
        i += 1;
    }
    return [{ t: 'table', head, rows }, i];
}
function readFence(lines, from) {
    const body = [];
    let i = from + 1;
    while (i < lines.length && !FENCE.test(lines[i])) {
        body.push(lines[i]);
        i += 1;
    }
    return [{ t: 'code', v: body.join('\n') }, i + 1];
}
function readQuote(lines, from) {
    const inner = [];
    let i = from;
    while (i < lines.length && QUOTE.test(lines[i])) {
        inner.push(lines[i].replace(/^> ?/, ''));
        i += 1;
    }
    return [{ t: 'quote', c: parseBlocks(inner.join('\n')) }, i];
}
function readList(lines, from) {
    const first = ORDERED.exec(lines[from]);
    const ordered = first !== null;
    const texts = [];
    let i = from;
    for (; i < lines.length; i += 1) {
        const line = lines[i];
        const match = ordered ? NESTED_ORDERED.exec(line) : NESTED_BULLET.exec(line);
        if (match)
            texts.push(match[ordered ? 2 : 1]);
        else if (/^\s+\S/.test(line) && texts.length > 0)
            texts[texts.length - 1] += `\n${line.trim()}`;
        else
            break;
    }
    const start = ordered ? Number(first?.[1]) : 1;
    return [{ t: 'list', ordered, start, items: texts.map(parseInline) }, i];
}
function readParagraph(lines, from) {
    const body = [];
    let i = from;
    while (i < lines.length && lines[i].trim() !== '' && (i === from || !startsBlock(lines[i]))) {
        body.push(lines[i]);
        i += 1;
    }
    return [{ t: 'p', c: parseInline(body.join('\n')) }, i];
}
function readBlock(lines, i) {
    const line = lines[i];
    const heading = HEADING.exec(line);
    if (FENCE.test(line))
        return readFence(lines, i);
    if (heading)
        return [{ t: 'h', level: heading[1].length, c: parseInline(heading[2]) }, i + 1];
    if (RULE.test(line))
        return [{ t: 'hr' }, i + 1];
    if (QUOTE.test(line))
        return readQuote(lines, i);
    if (BULLET.test(line) || ORDERED.test(line))
        return readList(lines, i);
    if (isTableStart(lines, i))
        return readTable(lines, i);
    return readParagraph(lines, i);
}
/** Parses the block markdown of the core's `md` markup into the allow-listed nodes (no HTML, no setext, no nesting of lists). */
export function parseBlocks(source) {
    const lines = source.replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let i = 0;
    while (i < lines.length) {
        if (lines[i].trim() === '') {
            i += 1;
        }
        else {
            const [block, next] = readBlock(lines, i);
            out.push(block);
            i = next;
        }
    }
    return out;
}
