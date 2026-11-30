"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_FIELD_VALUE_UNITS = exports.MAX_FIELD_NAME_UNITS = exports.MAX_FIELDS = exports.MAX_DESCRIPTION_UNITS = exports.MAX_TITLE_UNITS = exports.MAX_EMBED_TOTAL_UNITS = exports.MAX_EMBEDS = exports.MAX_CUSTOM_ID_UNITS = exports.MAX_LABEL_UNITS = exports.MAX_ROWS = exports.MAX_PER_ROW = exports.MAX_BUTTONS = exports.MAX_MESSAGES = exports.MAX_CHUNKS = exports.MAX_CONTENT_UNITS = void 0;
Object.defineProperty(exports, "textProblem", { enumerable: true, get: function () { return textProblem; } });
Object.defineProperty(exports, "actionRows", { enumerable: true, get: function () { return actionRows; } });
Object.defineProperty(exports, "richOf", { enumerable: true, get: function () { return richOf; } });
Object.defineProperty(exports, "buildMessages", { enumerable: true, get: function () { return buildMessages; } });
const md_js_1 = require("./md.js");
exports.MAX_CONTENT_UNITS = 2000;
exports.MAX_CHUNKS = 3;
/** Messages one delivery may become once sanitizing has split long chunks. */
exports.MAX_MESSAGES = 10;
exports.MAX_BUTTONS = 25;
exports.MAX_PER_ROW = 5;
exports.MAX_ROWS = 5;
exports.MAX_LABEL_UNITS = 80;
exports.MAX_CUSTOM_ID_UNITS = 100;
exports.MAX_EMBEDS = 10;
exports.MAX_EMBED_TOTAL_UNITS = 6000;
exports.MAX_TITLE_UNITS = 256;
exports.MAX_DESCRIPTION_UNITS = 4096;
exports.MAX_FIELDS = 25;
exports.MAX_FIELD_NAME_UNITS = 256;
exports.MAX_FIELD_VALUE_UNITS = 1024;
const ZWSP = '\u200B';
const CUSTOM_ID_SHAPE = /^[\x21-\x7e]{1,100}$/;
const SAFE_URL = /^https?:\/\/[^\s<>"\\]{1,2000}$/;
const BUTTON_STYLE = { primary: 1, neutral: 2, danger: 4 };
/** State of a card: footer glyph and Discord's brand colours (decimal). */
const CARD_STATE = {
    pending: ['⏳', 0xfee75c], open: ['🔵', 0x5865f2], done: ['✅', 0x57f287], expired: ['⌛', 0x99aab5], cancelled: ['🚫', 0xed4245],
};
/** The code of the first reason the plan cannot go as text, or null. A plan with no chunk is for the caller to judge. */
function textProblem(plan) {
    if (plan.markup !== 'md' && plan.markup !== 'plain')
        return 'MARKUP_UNSUPPORTED';
    if (plan.chunks.length > exports.MAX_CHUNKS)
        return 'TOO_MANY_CHUNKS';
    for (const chunk of plan.chunks) {
        if (chunk.trim() === '')
            return 'CHUNK_EMPTY';
        if (chunk.length > exports.MAX_CONTENT_UNITS)
            return 'CHUNK_TOO_LONG';
    }
    return null;
}
function buttonProblem({ button, data }) {
    return button.label.trim() === '' || button.label.length > exports.MAX_LABEL_UNITS || !CUSTOM_ID_SHAPE.test(data) || data.length > exports.MAX_CUSTOM_ID_UNITS;
}
function buttonOf({ button, data }) {
    return { type: 2, style: BUTTON_STYLE[button.style] ?? 2, label: button.label, custom_id: data };
}
/**
 * The action rows of the plan's signed buttons, in order, one row per `button.row`, the signed payload as each `custom_id`; `[]`
 * when there is none; `'BAD_BUTTONS'` beyond 25 buttons, 5 to a row or 5 rows, with an unreadable label, a payload that is not a
 * `custom_id` or the same payload twice (Discord refuses a duplicate `custom_id` in a message).
 */
function actionRows(buttons) {
    if (buttons.length > exports.MAX_BUTTONS || buttons.some(buttonProblem) || new Set(buttons.map((b) => b.data)).size !== buttons.length)
        return 'BAD_BUTTONS';
    const rows = [];
    let lastRow;
    for (const signed of buttons) {
        if (signed.button.row !== lastRow)
            rows.push([]);
        lastRow = signed.button.row;
        rows[rows.length - 1]?.push(buttonOf(signed));
    }
    if (rows.length > exports.MAX_ROWS || rows.some((row) => row.length > exports.MAX_PER_ROW))
        return 'BAD_BUTTONS';
    return rows.map((components) => ({ type: 1, components }));
}
const NONE = { kind: 'none' };
const prose = (text) => (text.trim() === '' ? NONE : { kind: 'prose', text });
const safeUrl = (url) => (url !== undefined && SAFE_URL.test(url) ? url : undefined);
function fieldOf(label, value) {
    return { name: label.trim() === '' ? ZWSP : (0, md_js_1.escapeMarkdown)(label), value: value.trim() === '' ? ZWSP : (0, md_js_1.escapeMarkdown)(value), inline: false };
}
/** The embed of a summary or a card, or `null` when a part exceeds Discord's limit (the chunks go out instead). */
function embedOf(block, state) {
    const title = (0, md_js_1.escapeMarkdown)(block.title);
    const description = block.body === undefined ? '' : (0, md_js_1.escapeMarkdown)(block.body);
    const fields = block.fields.map((field) => fieldOf(field.label, field.value));
    const url = safeUrl(block.url);
    const tooBig = title.length > exports.MAX_TITLE_UNITS || description.length > exports.MAX_DESCRIPTION_UNITS || fields.length > exports.MAX_FIELDS
        || fields.some((f) => f.name.length > exports.MAX_FIELD_NAME_UNITS || f.value.length > exports.MAX_FIELD_VALUE_UNITS);
    if (tooBig)
        return null;
    if (title.trim() === '' && description.trim() === '' && fields.length === 0)
        return NONE;
    const embed = {
        ...(title.trim() === '' ? {} : { title, ...(url === undefined ? {} : { url }) }),
        ...(description.trim() === '' ? {} : { description }),
        ...(fields.length === 0 ? {} : { fields }),
        ...(state === undefined ? {} : { color: state[1], footer: { text: state[0] } }),
    };
    return { kind: 'embed', embed };
}
function progressText(label, permille) {
    return permille === undefined ? (0, md_js_1.escapeMarkdown)(label) : `${(0, md_js_1.escapeMarkdown)(label)} (${Math.round(Math.min(1000, Math.max(0, permille)) / 10)}%)`;
}
/** The embed of a card: the glyph of its state and the core's word for it in the footer (plain text: a footer renders no markdown), the state's colour; null for a state with no glyph. */
function cardEmbed(block) {
    const state = CARD_STATE[block.state];
    if (state === undefined)
        return null;
    return embedOf(block, [block.stateLabel === undefined ? state[0] : `${state[0]} ${block.stateLabel}`, state[1]]);
}
/** One plan block as prose, an embed, nothing, or `null` when the connector cannot draw it from its own data (or it exceeds a limit). */
function renderBlock(block) {
    switch (block.type) {
        case 'text': return block.markup === 'md' ? prose((0, md_js_1.sanitizeMd)(block.text)) : block.markup === 'plain' ? prose((0, md_js_1.escapeMarkdown)(block.text)) : null;
        case 'notice': return prose((0, md_js_1.escapeMarkdown)(block.text));
        case 'progress': return prose(progressText(block.label, block.permille));
        case 'choices': return block.prompt === undefined ? NONE : prose((0, md_js_1.escapeMarkdown)(block.prompt));
        case 'attachment': return prose(`📎 ${(0, md_js_1.escapeMarkdown)(block.name)}`);
        case 'summary': return embedOf(block);
        case 'card': return cardEmbed(block);
        case 'outcome':
        case 'answerOn': return block.line === undefined ? null : prose((0, md_js_1.escapeMarkdown)(block.line));
        default: return null;
    }
}
function embedUnits(embed) {
    const fields = (embed.fields ?? []).reduce((sum, f) => sum + f.name.length + f.value.length, 0);
    return (embed.title?.length ?? 0) + (embed.description?.length ?? 0) + (embed.footer?.text.length ?? 0) + fields;
}
/** The prose before the first card, the embeds, and the prose after a card as description-only embeds; null when it cannot be drawn or fit. */
function drawBlocks(blocks) {
    const lead = [];
    const embeds = [];
    let trailing = [];
    const flush = () => {
        if (trailing.length > 0)
            embeds.push({ description: trailing.join('\n\n') });
        trailing = [];
    };
    for (const block of blocks) {
        const drawn = renderBlock(block);
        if (drawn === null)
            return null;
        if (drawn.kind === 'prose')
            (embeds.length === 0 ? lead : trailing).push(drawn.text);
        if (drawn.kind === 'embed') {
            flush();
            embeds.push(drawn.embed);
        }
    }
    flush();
    const content = lead.join('\n\n');
    return { ...(content === '' ? {} : { content }), embeds };
}
function fits(rich) {
    const total = rich.embeds.reduce((sum, embed) => sum + embedUnits(embed), 0);
    const long = rich.embeds.some((embed) => (embed.description?.length ?? 0) > exports.MAX_DESCRIPTION_UNITS);
    return (rich.content?.length ?? 0) <= exports.MAX_CONTENT_UNITS && rich.embeds.length <= exports.MAX_EMBEDS && total <= exports.MAX_EMBED_TOTAL_UNITS && !long;
}
/**
 * The drawing of `plan.blocks`, or null when the chunks go out instead: no blocks, a block that cannot be drawn, one over a limit,
 * or no card to draw (a plan of prose goes as the core's own chunks) / only blank cards. A plan with NO chunk is all blocks: its
 * drawing is returned even when it is empty (a set of choices whose buttons are all there is), the buttons go under it.
 */
function richOf(plan) {
    const { blocks } = plan;
    if (blocks === undefined)
        return null;
    const rich = drawBlocks(blocks);
    if (rich === null || !fits(rich))
        return null;
    if (plan.chunks.length === 0)
        return rich;
    const hasCard = blocks.some((block) => block.type === 'summary' || block.type === 'card');
    return hasCard && (rich.content !== undefined || rich.embeds.length > 0) ? rich : null;
}
// ---- messages ----------------------------------------------------------------------------------------------------------
/** The pieces of one chunk: plain text escaped then cut; `md` sanitised, cut and sanitised again piece by piece. Null when they do not settle. */
function piecesOf(plan, chunk) {
    return plan.markup === 'plain' ? (0, md_js_1.splitSafe)((0, md_js_1.escapeMarkdown)(chunk), exports.MAX_CONTENT_UNITS) : (0, md_js_1.splitSanitized)(chunk, exports.MAX_CONTENT_UNITS);
}
/** The chunks as messages: sanitized for the plan's markup, long ones split; the buttons under the last. Null when too many. */
function chunkMessages(plan, rows) {
    const pieces = [];
    for (const chunk of plan.chunks) {
        const cut = piecesOf(plan, chunk);
        if (cut === null)
            return null;
        pieces.push(...cut);
    }
    if (pieces.length > exports.MAX_MESSAGES)
        return null;
    return pieces.map((content, index) => (index === pieces.length - 1 && rows.length > 0 ? { content, components: rows, suppressEmbeds: true } : { content, suppressEmbeds: true }));
}
/**
 * The messages of a plan and its signed buttons: one message of embeds when `plan.blocks` can all be drawn and fit, else one
 * message per chunk with the buttons under the last. `[]` when there is nothing to send; a code string (`MARKUP_UNSUPPORTED`,
 * `TOO_MANY_CHUNKS`, `CHUNK_EMPTY`, `CHUNK_TOO_LONG`, `BAD_BUTTONS`, `BUTTONS_WITHOUT_TEXT`) when the plan breaks the profile.
 */
function buildMessages(plan, buttons) {
    const problem = textProblem(plan);
    if (problem !== null)
        return problem;
    const rows = actionRows(buttons);
    if (rows === 'BAD_BUTTONS')
        return rows;
    const rich = richOf(plan);
    if (rich !== null) {
        const nothing = rich.content === undefined && rich.embeds.length === 0 && rows.length === 0;
        return nothing ? [] : [{ ...rich, ...(rows.length > 0 ? { components: rows } : {}), suppressEmbeds: false }];
    }
    if (plan.chunks.length === 0)
        return rows.length > 0 ? 'BUTTONS_WITHOUT_TEXT' : [];
    return chunkMessages(plan, rows) ?? 'CHUNK_TOO_LONG';
}
