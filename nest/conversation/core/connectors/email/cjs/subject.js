"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
Object.defineProperty(exports, "subjectOf", { enumerable: true, get: function () { return subjectOf; } });
const html_js_1 = require("./html.js");
const ids_js_1 = require("./ids.js");
const MAX_SUBJECT_CHARS = 120;
/** Only this much of a block or chunk is read for the subject (the line is cut to 120 anyway): keeps the tag stripping linear. */
const MAX_SOURCE_CHARS = 1000;
function blockTitle(plan) {
    for (const block of plan.blocks ?? []) {
        if (block.type === 'card' || block.type === 'summary')
            return block.title;
        if (block.type === 'notice' || block.type === 'text')
            return block.text;
    }
    return undefined;
}
/** The first non-blank line of `text`; `asHtml`: the text is html (tags removed, entities decoded), otherwise it is text as it is. */
function firstLine(text, asHtml = true) {
    const head = (text ?? '').slice(0, MAX_SOURCE_CHARS);
    const plain = asHtml ? (0, html_js_1.htmlToText)(head) : head;
    return plain.split('\n').map((line) => line.trim()).find((line) => line !== '') ?? '';
}
/** The subject of the e-mail of `plan`. */
function subjectOf(plan, options) {
    const line = firstLine(blockTitle(plan)) || firstLine(plan.chunks[0], plan.markup === 'html');
    const title = options.redact((0, ids_js_1.singleLine)(line === '' ? options.fallback : line, MAX_SUBJECT_CHARS));
    const replied = options.reply && !/^re:/i.test(title) ? `Re: ${title}` : title;
    return (0, ids_js_1.singleLine)(`${options.prefix ?? ''}${replied}`, MAX_SUBJECT_CHARS + 40);
}
