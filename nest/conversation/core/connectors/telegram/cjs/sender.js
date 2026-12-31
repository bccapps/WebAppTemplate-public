"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TelegramSender = void 0;
const index_js_1 = require("../../core/cjs/index.js");
const failures_js_1 = require("./failures.js");
const html_js_1 = require("./html.js");
const outbound_js_1 = require("./outbound.js");
const ANSWER_MAX_CHARS = 200;
const CALLBACK_ID = /^[\x21-\x7e]{1,128}$/;
const refused = (code) => ({ result: (0, index_js_1.failedResult)('permanent', code), sent: [] });
function isFailure(outcome) {
    return !outcome.ok;
}
/** An html plan with every chunk reduced to Telegram's tag set (the core's own html comes back unchanged); other markup as it is. */
function htmlSafe(plan) {
    return plan.markup === 'html' ? { ...plan, chunks: plan.chunks.map(html_js_1.sanitizeTelegramHtml) } : plan;
}
/** The chat, the plan and its keyboard, or the code of the first thing wrong with them. */
function prepare(request) {
    const chatId = (0, outbound_js_1.chatIdOf)(request.target.address);
    if (chatId === null)
        return 'BAD_ADDRESS';
    const plan = htmlSafe(request.plan);
    const problem = (0, outbound_js_1.textProblem)(plan);
    if (problem !== null)
        return problem;
    const keyboard = (0, outbound_js_1.keyboardOf)(request.buttons);
    return keyboard === 'BAD_KEYBOARD' ? keyboard : { chatId, plan, keyboard, silent: request.target.silent === true };
}
function messageIdFrom(outcome) {
    if (!outcome.ok || typeof outcome.result !== 'object' || outcome.result === null)
        return null;
    const id = outcome.result.message_id;
    return typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? String(id) : null;
}
function textPayload(prepared, text) {
    return {
        chat_id: prepared.chatId, text, link_preview_options: { is_disabled: true },
        ...(prepared.plan.markup === 'html' ? { parse_mode: 'HTML' } : {}),
    };
}
class TelegramSender {
    #api;
    #redact;
    #files;
    constructor(api, redact, files) {
        this.#api = api;
        this.#redact = redact;
        this.#files = files;
    }
    async send(request) {
        const prepared = prepare(request);
        if (typeof prepared === 'string')
            return refused(prepared);
        const { chunks } = prepared.plan;
        const files = this.#files.sendsAttachments ? prepared.plan.attachments : [];
        const problem = this.#files.attachmentProblem(files);
        if (problem !== null)
            return refused(problem);
        if (chunks.length === 0 && files.length === 0)
            return prepared.keyboard === null ? { result: { status: 'skipped', code: 'NOTHING_TO_SEND' }, sent: [] } : refused('BUTTONS_WITHOUT_TEXT');
        if (chunks.length === 0 && prepared.keyboard !== null)
            return refused('BUTTONS_WITHOUT_TEXT');
        const loaded = files.length === 0 ? [] : await this.#files.readAttachments(files);
        if (!Array.isArray(loaded))
            return { result: loaded, sent: [] };
        const sent = [];
        for (const [index, text] of chunks.entries()) {
            const keyboard = index === chunks.length - 1 ? prepared.keyboard : null;
            const outcome = await this.#sendOne(prepared, text, keyboard);
            if (isFailure(outcome))
                return { result: (0, failures_js_1.failureResult)(outcome), sent };
            const ref = messageIdFrom(outcome);
            if (ref !== null)
                sent.push(ref);
        }
        if (loaded.length > 0) {
            const attached = await this.#files.sendFiles(request.target, loaded);
            sent.push(...attached.sent);
            if (attached.result.status === 'failed')
                return { result: attached.result, sent };
        }
        const skipped = prepared.plan.attachments.length > 0 && !this.#files.sendsAttachments;
        return { result: skipped ? (0, index_js_1.sentResult)('ATTACHMENTS_SKIPPED') : (0, index_js_1.sentResult)(), sent };
    }
    #sendOne(prepared, text, keyboard) {
        const payload = { ...textPayload(prepared, text), ...(prepared.silent ? { disable_notification: true } : {}), ...(keyboard === null ? {} : { reply_markup: keyboard }) };
        return this.#api.call('sendMessage', payload, { lane: 'send' });
    }
    async edit(request) {
        const prepared = prepare(request);
        if (typeof prepared === 'string')
            return refused(prepared);
        const previous = request.previous.map(outbound_js_1.messageIdOf);
        if (previous.length === 0 || previous.some((id) => id === null))
            return refused('BAD_PREVIOUS');
        const ids = previous;
        return prepared.plan.chunks.length === 0 ? this.#swapKeyboard(prepared, ids) : this.#redraw(prepared, ids);
    }
    async #swapKeyboard(prepared, ids) {
        const last = ids[ids.length - 1] ?? 0;
        const payload = { chat_id: prepared.chatId, message_id: last, reply_markup: prepared.keyboard ?? outbound_js_1.NO_KEYBOARD };
        const outcome = await this.#api.call('editMessageReplyMarkup', payload, { lane: 'send' });
        const sent = ids.map(String);
        if (isFailure(outcome) && outcome.kind !== 'NOT_MODIFIED')
            return { result: (0, failures_js_1.failureResult)(outcome), sent };
        return { result: (0, index_js_1.sentResult)('KEYBOARD_EDITED'), sent };
    }
    async #redraw(prepared, ids) {
        const { chunks } = prepared.plan;
        const sent = [];
        for (const [index, text] of chunks.entries()) {
            const keyboard = index === chunks.length - 1 ? prepared.keyboard : null;
            const id = ids[index];
            const outcome = id === undefined ? await this.#sendOne(prepared, text, keyboard) : await this.#editOne(prepared, id, text, keyboard);
            if (isFailure(outcome) && (id === undefined || outcome.kind !== 'NOT_MODIFIED'))
                return { result: (0, failures_js_1.failureResult)(outcome), sent };
            const ref = id === undefined ? messageIdFrom(outcome) : String(id);
            if (ref !== null)
                sent.push(ref);
        }
        const leftover = await this.#dropSurplus(prepared.chatId, ids.slice(chunks.length));
        return { result: leftover ?? (0, index_js_1.sentResult)('EDITED'), sent };
    }
    #editOne(prepared, id, text, keyboard) {
        const payload = { ...textPayload(prepared, text), message_id: id, reply_markup: keyboard ?? outbound_js_1.NO_KEYBOARD };
        return this.#api.call('editMessageText', payload, { lane: 'send' });
    }
    /** The messages an edit no longer needs go; null when all gone (or already gone), else the failure. */
    async #dropSurplus(chatId, ids) {
        for (const id of ids) {
            const outcome = await this.#api.call('deleteMessage', { chat_id: chatId, message_id: id }, { lane: 'send' });
            if (isFailure(outcome) && outcome.kind !== 'MESSAGE_GONE')
                return (0, failures_js_1.failureResult)(outcome);
        }
        return null;
    }
    async remove(request) {
        const chatId = (0, outbound_js_1.chatIdOf)(request.target.address);
        if (chatId === null)
            return (0, index_js_1.failedResult)('permanent', 'BAD_ADDRESS');
        const ids = request.refs.map(outbound_js_1.messageIdOf);
        if (ids.some((id) => id === null))
            return (0, index_js_1.failedResult)('permanent', 'BAD_REF');
        if (ids.length === 0)
            return { status: 'skipped', code: 'NOTHING_TO_DELETE' };
        return (await this.#dropSurplus(chatId, ids)) ?? (0, index_js_1.sentResult)('DELETED');
    }
    /** « typing… » in a chat: Telegram shows it for five seconds, or until the bot's next message there. */
    async typing(address) {
        const chatId = (0, outbound_js_1.chatIdOf)(address);
        if (chatId === null)
            return (0, index_js_1.failedResult)('permanent', 'BAD_ADDRESS');
        const outcome = await this.#api.call('sendChatAction', { chat_id: chatId, action: 'typing' }, { lane: 'typing', timeoutMs: 4_000 });
        return isFailure(outcome) ? (0, failures_js_1.failureResult)(outcome) : (0, index_js_1.sentResult)();
    }
    /** The bot's « seen » reaction on its own messages (`setMessageReaction` replaces the bot's reaction: marking twice changes nothing). */
    async markSeen(request) {
        const chatId = (0, outbound_js_1.chatIdOf)(request.target.address);
        if (chatId === null)
            return (0, index_js_1.failedResult)('permanent', 'BAD_ADDRESS');
        return (0, index_js_1.markEach)(request.refs, async (ref) => {
            const id = (0, outbound_js_1.messageIdOf)(ref);
            if (id === null)
                return (0, index_js_1.failedResult)('permanent', 'BAD_REF');
            const payload = { chat_id: chatId, message_id: id, reaction: [{ type: 'emoji', emoji: index_js_1.SEEN_EMOJI }] };
            const outcome = await this.#api.call('setMessageReaction', payload, { lane: 'seen', timeoutMs: index_js_1.SEEN_TIMEOUT_MS });
            return isFailure(outcome) ? (0, failures_js_1.failureResult)(outcome) : (0, index_js_1.sentResult)();
        });
    }
    /** Closes the progress bar of a pressed button (`text`: a short notice, masked by the connector's `Redactor`, 200 characters at most). */
    async answer(callbackQueryId, text) {
        if (!CALLBACK_ID.test(callbackQueryId))
            return (0, index_js_1.failedResult)('permanent', 'BAD_QUERY_ID');
        const notice = text === undefined ? '' : [...this.#redact(text)].slice(0, ANSWER_MAX_CHARS).join('');
        const payload = { callback_query_id: callbackQueryId, ...(notice === '' ? {} : { text: notice }) };
        const outcome = await this.#api.call('answerCallbackQuery', payload, { lane: 'answer', timeoutMs: 10_000 });
        return isFailure(outcome) ? (0, failures_js_1.failureResult)(outcome) : (0, index_js_1.sentResult)();
    }
}
Object.defineProperty(exports, "TelegramSender", { enumerable: true, get: function () { return TelegramSender; } });
