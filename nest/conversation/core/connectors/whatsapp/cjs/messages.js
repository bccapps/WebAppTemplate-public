"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_BUTTON_BODY_UNITS = exports.MAX_BUTTON_ID_UNITS = exports.MAX_BUTTON_TITLE_UNITS = exports.MAX_BUTTONS = exports.MAX_CHUNKS = exports.MAX_TEXT_UNITS = void 0;
Object.defineProperty(exports, "replyButtons", { enumerable: true, get: function () { return replyButtons; } });
Object.defineProperty(exports, "buildMessages", { enumerable: true, get: function () { return buildMessages; } });
const format_js_1 = require("./format.js");
exports.MAX_TEXT_UNITS = 4096;
exports.MAX_CHUNKS = 3;
exports.MAX_BUTTONS = 3;
exports.MAX_BUTTON_TITLE_UNITS = 20;
exports.MAX_BUTTON_ID_UNITS = 256;
exports.MAX_BUTTON_BODY_UNITS = 1024;
const ID_SHAPE = /^[\x21-\x7e]{1,256}$/;
/** The code of the first reason the chunks cannot go as text, or null. */
function chunkProblem(chunks) {
    if (chunks.length > exports.MAX_CHUNKS)
        return 'TOO_MANY_CHUNKS';
    for (const chunk of chunks) {
        if (chunk.trim() === '')
            return 'CHUNK_EMPTY';
        if (chunk.length > exports.MAX_TEXT_UNITS)
            return 'CHUNK_TOO_LONG';
    }
    return null;
}
/** The reply buttons of the plan's signed buttons (title cleaned, id = the signed payload), or the code of what is wrong. */
function replyButtons(buttons) {
    if (buttons.length > exports.MAX_BUTTONS)
        return 'TOO_MANY_BUTTONS';
    const out = buttons.map(({ button, data }) => ({ id: data, title: (0, format_js_1.neutralizeMarkup)((0, format_js_1.dropControls)(button.label)).replace(/\s+/g, ' ').trim() }));
    if (out.some((b) => b.title === '' || b.title.length > exports.MAX_BUTTON_TITLE_UNITS || !ID_SHAPE.test(b.id) || b.id.length > exports.MAX_BUTTON_ID_UNITS))
        return 'BAD_BUTTONS';
    return new Set(out.map((b) => b.title)).size === out.length ? out : 'DUPLICATE_BUTTON_TITLE';
}
/** The text messages of the chunks before the last one, then the last one as the interactive body (split when it is over 1024). */
function withButtons(texts, buttons) {
    const last = texts[texts.length - 1] ?? '';
    const earlier = texts.slice(0, -1).map((body) => ({ type: 'text', body }));
    if (last.length <= exports.MAX_BUTTON_BODY_UNITS)
        return [...earlier, { type: 'buttons', body: last, buttons }];
    const [head, tail] = (0, format_js_1.splitTail)(last, exports.MAX_BUTTON_BODY_UNITS);
    return [...earlier, { type: 'text', body: head }, { type: 'buttons', body: tail, buttons }];
}
/**
 * The messages of a plan, in order, or the code of the first thing wrong with it (`MARKUP_UNSUPPORTED`, `TOO_MANY_CHUNKS`,
 * `CHUNK_EMPTY`, `CHUNK_TOO_LONG`, `TOO_MANY_BUTTONS`, `BAD_BUTTONS`, `DUPLICATE_BUTTON_TITLE`, `BUTTONS_WITHOUT_TEXT`). `[]` when
 * there is nothing to send (attachments only, or an empty plan).
 */
function buildMessages(plan, buttons) {
    if (plan.markup !== 'plain')
        return 'MARKUP_UNSUPPORTED';
    const problem = chunkProblem(plan.chunks);
    if (problem !== null)
        return problem;
    const replies = replyButtons(buttons);
    if (typeof replies === 'string')
        return replies;
    if (replies.length > 0 && plan.chunks.length === 0)
        return 'BUTTONS_WITHOUT_TEXT';
    const texts = plan.chunks.map((chunk) => (0, format_js_1.neutralizeMarkup)(chunk).trim());
    if (texts.some((text) => text === ''))
        return 'CHUNK_EMPTY';
    return replies.length === 0 ? texts.map((body) => ({ type: 'text', body })) : withButtons(texts, replies);
}
