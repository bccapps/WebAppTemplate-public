"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.NO_KEYBOARD = exports.MAX_CALLBACK_BYTES = exports.MAX_LABEL_UNITS = exports.MAX_PER_ROW = exports.MAX_BUTTONS = exports.MAX_CHUNKS = exports.MAX_MESSAGE_UNITS = void 0;
Object.defineProperty(exports, "chatIdOf", { enumerable: true, get: function () { return chatIdOf; } });
Object.defineProperty(exports, "messageIdOf", { enumerable: true, get: function () { return messageIdOf; } });
Object.defineProperty(exports, "textProblem", { enumerable: true, get: function () { return textProblem; } });
Object.defineProperty(exports, "keyboardOf", { enumerable: true, get: function () { return keyboardOf; } });
exports.MAX_MESSAGE_UNITS = 4096;
exports.MAX_CHUNKS = 3;
exports.MAX_BUTTONS = 20;
exports.MAX_PER_ROW = 8;
exports.MAX_LABEL_UNITS = 64;
exports.MAX_CALLBACK_BYTES = 64;
const CHAT_ID = /^-?[1-9]\d{0,15}$/;
const MESSAGE_ID = /^[1-9]\d{0,15}$/;
/** The empty keyboard: what an edit sends to remove the buttons of a message. */
exports.NO_KEYBOARD = { inline_keyboard: [] };
/** A chat id as the Bot API takes it (a safe integer), or null: the address is data of the host, checked, never echoed. */
function chatIdOf(address) {
    if (!CHAT_ID.test(address))
        return null;
    const id = Number(address);
    return Number.isSafeInteger(id) ? id : null;
}
/** A message id of the channel (what `sent` returned) as the Bot API takes it, or null. */
function messageIdOf(ref) {
    if (!MESSAGE_ID.test(ref))
        return null;
    const id = Number(ref);
    return Number.isSafeInteger(id) ? id : null;
}
/** The code of the first reason the plan cannot go as text, or null. A plan with no text is `edit`'s business (`textless`). */
function textProblem(plan) {
    if (plan.markup !== 'html' && plan.markup !== 'plain')
        return 'MARKUP_UNSUPPORTED';
    if (plan.chunks.length > exports.MAX_CHUNKS)
        return 'TOO_MANY_CHUNKS';
    for (const chunk of plan.chunks) {
        if (chunk.trim() === '')
            return 'CHUNK_EMPTY';
        if (chunk.length > exports.MAX_MESSAGE_UNITS)
            return 'CHUNK_TOO_LONG';
    }
    return null;
}
function buttonProblem({ button, data }) {
    const label = button.label;
    return label.trim() === '' || label.length > exports.MAX_LABEL_UNITS || data === '' || Buffer.byteLength(data, 'utf8') > exports.MAX_CALLBACK_BYTES;
}
/**
 * The inline keyboard of the plan's signed buttons, in order, grouped by `button.row`; `null` when there is none. Refused
 * (`BAD_KEYBOARD`, as a string) beyond 20 buttons or 8 to a row, with an unreadable label or payload.
 */
function keyboardOf(buttons) {
    if (buttons.length === 0)
        return null;
    if (buttons.length > exports.MAX_BUTTONS || buttons.some(buttonProblem))
        return 'BAD_KEYBOARD';
    const rows = [];
    let lastRow;
    for (const signed of buttons) {
        if (signed.button.row !== lastRow)
            rows.push([]);
        lastRow = signed.button.row;
        rows[rows.length - 1]?.push({ text: signed.button.label, callback_data: signed.data });
    }
    return rows.some((row) => row.length > exports.MAX_PER_ROW) ? 'BAD_KEYBOARD' : { inline_keyboard: rows };
}
