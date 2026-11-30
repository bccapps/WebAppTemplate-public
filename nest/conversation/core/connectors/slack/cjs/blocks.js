"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_CONTEXT_UNITS = exports.MAX_FIELD_UNITS = exports.MAX_SECTION_FIELDS = exports.MAX_VALUE_UNITS = exports.MAX_LABEL_UNITS = exports.MAX_PER_ROW = exports.MAX_BUTTONS = exports.MAX_BLOCKS = exports.MAX_CHUNKS = exports.MAX_TEXT_UNITS = void 0;
Object.defineProperty(exports, "textProblem", { enumerable: true, get: function () { return textProblem; } });
Object.defineProperty(exports, "actionBlocks", { enumerable: true, get: function () { return actionBlocks; } });
Object.defineProperty(exports, "blockKitOf", { enumerable: true, get: function () { return blockKitOf; } });
Object.defineProperty(exports, "buildMessages", { enumerable: true, get: function () { return buildMessages; } });
const mrkdwn_js_1 = require("./mrkdwn.js");
exports.MAX_TEXT_UNITS = 3000;
exports.MAX_CHUNKS = 3;
exports.MAX_BLOCKS = 50;
exports.MAX_BUTTONS = 25;
exports.MAX_PER_ROW = 5;
exports.MAX_LABEL_UNITS = 75;
exports.MAX_VALUE_UNITS = 2000;
/** `fields` of one `section` block. */
exports.MAX_SECTION_FIELDS = 10;
exports.MAX_FIELD_UNITS = 2000;
/** Text of a `context` element: kept to 2000 to stay well inside the documented limit (to be confirmed). */
exports.MAX_CONTEXT_UNITS = 2000;
const VALUE_SHAPE = /^[\x21-\x7e]{1,2000}$/;
const CARD_STATE_GLYPH = {
    pending: ':hourglass_flowing_sand:', open: ':large_blue_circle:', done: ':white_check_mark:', expired: ':hourglass:', cancelled: ':no_entry_sign:',
};
const mrkdwnText = (text) => ({ type: 'mrkdwn', text });
const section = (text) => ({ type: 'section', text: mrkdwnText(text) });
const context = (text) => ({ type: 'context', elements: [mrkdwnText(text)] });
/** The code of the first reason the plan cannot go as text, or null. A plan with no chunk is for the caller to judge. */
function textProblem(plan) {
    if (plan.markup !== 'mrkdwn' && plan.markup !== 'plain')
        return 'MARKUP_UNSUPPORTED';
    if (plan.chunks.length > exports.MAX_CHUNKS)
        return 'TOO_MANY_CHUNKS';
    for (const chunk of plan.chunks) {
        if (chunk.trim() === '')
            return 'CHUNK_EMPTY';
        if (chunk.length > exports.MAX_TEXT_UNITS)
            return 'CHUNK_TOO_LONG';
    }
    return null;
}
function buttonProblem({ button, data }) {
    return button.label.trim() === '' || button.label.length > exports.MAX_LABEL_UNITS || !VALUE_SHAPE.test(data) || data.length > exports.MAX_VALUE_UNITS;
}
function buttonElement({ button, data }, position) {
    const style = button.style === 'primary' || button.style === 'danger' ? { style: button.style } : {};
    return { type: 'button', action_id: `b${position}`, text: { type: 'plain_text', text: button.label, emoji: false }, value: data, ...style };
}
/**
 * The `actions` blocks of the plan's signed buttons, in order, one block per `button.row`, the signed payload as each button's
 * `value`; `[]` when there is none; `'BAD_BUTTONS'` beyond 25 buttons or 5 to a row, or with an unreadable label or value.
 */
function actionBlocks(buttons) {
    if (buttons.length > exports.MAX_BUTTONS || buttons.some(buttonProblem))
        return 'BAD_BUTTONS';
    const rows = [];
    let lastRow;
    buttons.forEach((signed, position) => {
        if (signed.button.row !== lastRow)
            rows.push([]);
        lastRow = signed.button.row;
        rows[rows.length - 1]?.push(buttonElement(signed, position));
    });
    if (rows.some((row) => row.length > exports.MAX_PER_ROW))
        return 'BAD_BUTTONS';
    return rows.map((elements) => ({ type: 'actions', elements }));
}
/** A text of the plan's markup, escaped for Slack. */
function planText(plan, text) {
    return plan.markup === 'plain' ? (0, mrkdwn_js_1.escapePlain)(text) : (0, mrkdwn_js_1.sanitizeMrkdwn)(text);
}
function fieldText(label, value) {
    return label === '' ? (0, mrkdwn_js_1.escapePlain)(value) : `*${(0, mrkdwn_js_1.escapePlain)(label)}*\n${(0, mrkdwn_js_1.escapePlain)(value)}`;
}
/** The `section` blocks of labelled fields, ten to a block; null when one field is longer than Slack takes. */
function fieldSections(fields) {
    const texts = fields.map((field) => fieldText(field.label, field.value));
    if (texts.some((text) => text.trim() === '' || text.length > exports.MAX_FIELD_UNITS))
        return null;
    const sections = [];
    for (let at = 0; at < texts.length; at += exports.MAX_SECTION_FIELDS)
        sections.push({ type: 'section', fields: texts.slice(at, at + exports.MAX_SECTION_FIELDS).map(mrkdwnText) });
    return sections;
}
/** `*title*` (a link on the title when the block has a plain http(s) address), then the body as plain text. */
function headline(title, url, body) {
    const safe = (0, mrkdwn_js_1.safeUrl)(url);
    const shown = (0, mrkdwn_js_1.escapePlain)(title);
    const head = title === '' ? '' : safe === null ? `*${shown}*` : `*<${safe}|${shown}>*`;
    return [head, body === undefined ? '' : (0, mrkdwn_js_1.escapePlain)(body)].filter((part) => part !== '').join('\n');
}
function titled(block, extra) {
    const text = headline(block.title, block.url, block.body);
    const fields = fieldSections(block.fields);
    if (fields === null || text.length > exports.MAX_TEXT_UNITS)
        return null;
    return [...(text === '' ? [] : [section(text)]), ...fields, ...extra];
}
/** One block of `text`, or null when it is blank (Slack rejects an empty `text`: the plan goes out as chunks) or longer than `max`. */
function capped(text, max, make) {
    return text.trim() === '' || text.length > max ? null : [make(text)];
}
function progressText(label, permille) {
    return permille === undefined ? (0, mrkdwn_js_1.escapePlain)(label) : `${(0, mrkdwn_js_1.escapePlain)(label)} (${Math.round(Math.min(1000, Math.max(0, permille)) / 10)}%)`;
}
/** A card: its headline and fields, then the glyph of its state and the core's word for it; null (chunks) for a state the connector has no glyph for. */
function cardBlocks(block) {
    const glyph = CARD_STATE_GLYPH[block.state];
    if (glyph === undefined)
        return null;
    return titled(block, [context(block.stateLabel === undefined ? glyph : `${glyph} ${(0, mrkdwn_js_1.escapePlain)(block.stateLabel)}`)]);
}
/** The core's own sentence of an `outcome` or an `answerOn` block (contract 1.5.0) as a context line; null (chunks) when the plan has none (an older core). */
function sentence(line) {
    return line === undefined ? null : capped((0, mrkdwn_js_1.escapePlain)(line), exports.MAX_CONTEXT_UNITS, context);
}
/** One plan block as Block Kit, or null when the connector cannot draw it from its own data (or it exceeds a limit). */
function renderBlock(block) {
    switch (block.type) {
        case 'text': return capped(block.markup === 'mrkdwn' ? (0, mrkdwn_js_1.sanitizeMrkdwn)(block.text) : (0, mrkdwn_js_1.escapePlain)(block.text), exports.MAX_TEXT_UNITS, section);
        case 'summary': return titled(block, []);
        case 'card': return cardBlocks(block);
        case 'notice': return capped((0, mrkdwn_js_1.escapePlain)(block.text), exports.MAX_CONTEXT_UNITS, context);
        case 'progress': return capped(progressText(block.label, block.permille), exports.MAX_CONTEXT_UNITS, context);
        case 'choices': return block.prompt === undefined ? [] : capped((0, mrkdwn_js_1.escapePlain)(block.prompt), exports.MAX_TEXT_UNITS, section);
        case 'attachment': return capped(`:paperclip: ${(0, mrkdwn_js_1.escapePlain)(block.name)}`, exports.MAX_CONTEXT_UNITS, context);
        case 'outcome':
        case 'answerOn': return sentence(block.line);
        default: return null;
    }
}
/** The Block Kit blocks of `plan.blocks`, or null when the chunks go out instead (no blocks, one the connector cannot draw, one over a limit). */
function blockKitOf(plan) {
    if (plan.blocks === undefined || plan.blocks.length === 0)
        return null;
    const rendered = [];
    for (const block of plan.blocks) {
        const drawn = renderBlock(block);
        if (drawn === null)
            return null;
        rendered.push(...drawn);
    }
    return rendered;
}
// ---- messages ----------------------------------------------------------------------------------------------------------
/** The notification fallback: the chunks together, cut inside the limit. */
function fallbackText(plan) {
    const joined = plan.chunks.map((chunk) => planText(plan, chunk)).join('\n\n');
    return joined === '' ? undefined : (0, mrkdwn_js_1.cutSafe)(joined, exports.MAX_TEXT_UNITS);
}
function withText(text, rest) {
    return text === undefined ? rest : { text, ...rest };
}
function chunkMessages(plan, actions) {
    const mrkdwn = plan.markup === 'mrkdwn';
    return plan.chunks.map((chunk, index) => {
        const text = planText(plan, chunk);
        const last = index === plan.chunks.length - 1;
        return last && actions.length > 0 ? { text, blocks: [section(text), ...actions], mrkdwn } : { text, mrkdwn };
    });
}
/**
 * The messages of a plan and its signed buttons: one Block Kit message when `plan.blocks` can all be drawn and fit, else one
 * message per chunk with the buttons under the last. `[]` when there is nothing to send; a code string (`MARKUP_UNSUPPORTED`,
 * `TOO_MANY_CHUNKS`, `CHUNK_EMPTY`, `CHUNK_TOO_LONG`, `BAD_BUTTONS`, `BUTTONS_WITHOUT_TEXT`) when the plan breaks the profile.
 */
function buildMessages(plan, buttons) {
    const problem = textProblem(plan);
    if (problem !== null)
        return problem;
    const actions = actionBlocks(buttons);
    if (actions === 'BAD_BUTTONS')
        return actions;
    const rich = blockKitOf(plan);
    if (rich !== null && rich.length + actions.length > 0 && rich.length + actions.length <= exports.MAX_BLOCKS) {
        return [withText(fallbackText(plan), { blocks: [...rich, ...actions], mrkdwn: plan.markup === 'mrkdwn' })];
    }
    if (plan.chunks.length === 0)
        return actions.length > 0 ? 'BUTTONS_WITHOUT_TEXT' : [];
    return chunkMessages(plan, actions);
}
