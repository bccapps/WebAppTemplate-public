"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.WhatsAppSender = exports.MAX_TEMPLATE_PARAM_UNITS = exports.MAX_TEMPLATE_PARAMS = void 0;
const index_js_1 = require("../../core/cjs/index.js");
const format_js_1 = require("./format.js");
const failures_js_1 = require("./failures.js");
const ids_js_1 = require("./ids.js");
const messages_js_1 = require("./messages.js");
const window_js_1 = require("./window.js");
const ACK_MAX_CHARS = 200;
const ACK_TIMEOUT_MS = 2_000;
const TEMPLATE_NAME = /^[a-z0-9_]{1,512}$/;
const TEMPLATE_LANG = /^[a-z]{2,3}(?:_[A-Z]{2,3})?$/;
exports.MAX_TEMPLATE_PARAMS = 20;
exports.MAX_TEMPLATE_PARAM_UNITS = 1024;
const refused = (code) => ({ result: (0, index_js_1.failedResult)('permanent', code), sent: [] });
const base = (to) => ({ messaging_product: 'whatsapp', recipient_type: 'individual', to });
function messagePayload(to, message, replyTo) {
    const context = replyTo === undefined ? {} : { context: { message_id: replyTo } };
    if (message.type === 'text')
        return { ...base(to), type: 'text', text: { preview_url: false, body: message.body }, ...context };
    const buttons = message.buttons.map(({ id, title }) => ({ type: 'reply', reply: { id, title } }));
    return { ...base(to), type: 'interactive', interactive: { type: 'button', body: { text: message.body }, action: { buttons } }, ...context };
}
/** The address, the quoted message and the messages, or the code of the first thing wrong with them. */
function prepare(request) {
    const { address, thread } = request.target;
    if (!(0, ids_js_1.isWaId)(address))
        return 'BAD_ADDRESS';
    if (thread !== undefined && !(0, ids_js_1.isWamid)(thread))
        return 'BAD_THREAD';
    const messages = (0, messages_js_1.buildMessages)(request.plan, request.buttons);
    return typeof messages === 'string' ? messages : { to: address, replyTo: thread, messages };
}
/** A template parameter: redacted, one line (Meta refuses newlines, tabs and long runs of spaces), markers neutralised; null when empty or too long. */
function cleanParam(value, redact) {
    if (typeof value !== 'string')
        return null;
    const text = (0, format_js_1.neutralizeMarkup)(redact(value)).replace(/\s+/g, ' ').trim();
    return text === '' || text.length > exports.MAX_TEMPLATE_PARAM_UNITS ? null : text;
}
class WhatsAppSender {
    #api;
    #instance;
    #redact;
    #window;
    #clock;
    constructor(api, instance, redact, window, clock) {
        this.#api = api;
        this.#instance = instance;
        this.#redact = redact;
        this.#window = window;
        this.#clock = clock;
    }
    async send(request) {
        const prepared = prepare(request);
        if (typeof prepared === 'string')
            return refused(prepared);
        if (prepared.messages.length === 0)
            return { result: { status: 'skipped', code: request.plan.attachments.length > 0 ? 'ATTACHMENTS_SKIPPED' : 'NOTHING_TO_SEND' }, sent: [] };
        if ((0, window_js_1.isWindowClosed)(this.#window, prepared.to, this.#clock()))
            return refused(failures_js_1.OUTSIDE_WINDOW);
        const sent = [];
        for (const [index, message] of prepared.messages.entries()) {
            const outcome = await this.#api.post(messagePayload(prepared.to, message, index === 0 ? prepared.replyTo : undefined), 'send');
            if (!outcome.ok)
                return { result: outcome.result, sent };
            if (outcome.wamid !== null)
                sent.push(outcome.wamid);
        }
        return { result: request.plan.attachments.length > 0 ? (0, index_js_1.sentResult)('ATTACHMENTS_SKIPPED') : (0, index_js_1.sentResult)(), sent };
    }
    /** `POST /messages` with `type: template`: the way out once the window is closed. Never checked against the window. */
    async sendTemplate(request) {
        const { address } = request.target;
        if (!(0, ids_js_1.isWaId)(address))
            return refused('BAD_ADDRESS');
        if (typeof request.name !== 'string' || !TEMPLATE_NAME.test(request.name))
            return refused('BAD_TEMPLATE_NAME');
        if (typeof request.lang !== 'string' || !TEMPLATE_LANG.test(request.lang))
            return refused('BAD_TEMPLATE_LANG');
        if (!Array.isArray(request.params) || request.params.length > exports.MAX_TEMPLATE_PARAMS)
            return refused('BAD_TEMPLATE_PARAMS');
        const params = request.params.map((value) => cleanParam(value, this.#redact));
        if (params.some((param) => param === null))
            return refused('BAD_TEMPLATE_PARAMS');
        const components = params.length === 0 ? [] : [{ type: 'body', parameters: params.map((text) => ({ type: 'text', text })) }];
        const payload = { ...base(address), type: 'template', template: { name: request.name, language: { code: request.lang }, components } };
        const outcome = await this.#api.post(payload, 'send');
        if (!outcome.ok)
            return { result: outcome.result, sent: [] };
        return { result: (0, index_js_1.sentResult)(), sent: outcome.wamid === null ? [] : [outcome.wamid] };
    }
    /**
     * The acknowledgement of a pressed button. WhatsApp wants none (no 3 s rule, no callback to answer): with no notice there is
     * nothing to send (`skipped/ACK_NOT_NEEDED`); with a `text` (masked by the connector's `Redactor`, neutralised, one paragraph of
     * at most 200 characters) it is a text message to the person who pressed, who has just written (the window is open). An origin
     * of another number (`phoneNumberId` is not this instance) is `permanent/BAD_ORIGIN`: a press of another connector is not ours.
     */
    async acknowledge(origin, text) {
        const notice = text === undefined ? '' : (0, format_js_1.cutSafe)((0, format_js_1.boundCodePoints)((0, format_js_1.neutralizeMarkup)(this.#redact(text)).replace(/\s+/g, ' ').trim(), ACK_MAX_CHARS), ACK_MAX_CHARS);
        if (notice === '')
            return { status: 'skipped', code: 'ACK_NOT_NEEDED' };
        const to = origin.user;
        if (origin.phoneNumberId !== this.#instance || !(0, ids_js_1.isWaId)(to))
            return (0, index_js_1.failedResult)('permanent', 'BAD_ORIGIN');
        const outcome = await this.#api.post(messagePayload(to, { type: 'text', body: notice }, undefined), 'answer', ACK_TIMEOUT_MS);
        return outcome.ok ? (0, index_js_1.sentResult)() : outcome.result;
    }
}
Object.defineProperty(exports, "WhatsAppSender", { enumerable: true, get: function () { return WhatsAppSender; } });
