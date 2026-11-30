"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SignalSender = exports.SEND_TIMEOUT_MS = exports.MAX_CHUNKS = exports.MAX_TEXT_UNITS = void 0;
Object.defineProperty(exports, "recipientOf", { enumerable: true, get: function () { return recipientOf; } });
const index_js_1 = require("../../core/cjs/index.js");
const failures_js_1 = require("./failures.js");
const format_js_1 = require("./format.js");
const ids_js_1 = require("./ids.js");
exports.MAX_TEXT_UNITS = 2000;
exports.MAX_CHUNKS = 3;
/** The deadline of one `send` request (the daemon contacts Signal's servers and may retry), ms. */
exports.SEND_TIMEOUT_MS = 30_000;
const refused = (code) => ({ result: (0, index_js_1.failedResult)('permanent', code), sent: [] });
/** The recipient, as `send` takes it: a UUID (lower case) or an E.164 number; null for anything else (a username, a group, junk). */
function recipientOf(address) {
    const uuid = (0, ids_js_1.uuidOf)(address);
    if (uuid !== null)
        return uuid;
    return (0, ids_js_1.isPhoneNumber)(address) ? address : null;
}
/** The text of each chunk, cleaned, or the code of the first thing wrong with the plan. */
function textsOf(plan) {
    if (plan.markup !== 'plain')
        return 'MARKUP_UNSUPPORTED';
    if (plan.buttons.length > 0)
        return 'BUTTONS_UNSUPPORTED';
    if (plan.chunks.length > exports.MAX_CHUNKS)
        return 'TOO_MANY_CHUNKS';
    const texts = plan.chunks.map((chunk) => (0, format_js_1.dropControls)(chunk).trim());
    if (texts.some((text) => text === ''))
        return 'CHUNK_EMPTY';
    return texts.some((text) => text.length > exports.MAX_TEXT_UNITS) ? 'CHUNK_TOO_LONG' : texts;
}
class SignalSender {
    #o;
    #lastSendAt = null;
    constructor(options) {
        this.#o = options;
    }
    /** The recipient and the texts, or the code of the first thing wrong (the plan, the buttons, the address, the daemon's own account). */
    #prepare(request) {
        const to = recipientOf(request.target.address);
        if (to === null)
            return 'BAD_ADDRESS';
        if (to === this.#o.account || to === this.#o.selfUuid)
            return 'SELF_RECIPIENT';
        if (request.buttons.length > 0)
            return 'BUTTONS_UNSUPPORTED';
        const texts = textsOf(request.plan);
        return typeof texts === 'string' ? texts : { to, texts };
    }
    async send(request) {
        const prepared = this.#prepare(request);
        if (typeof prepared === 'string')
            return refused(prepared);
        if (prepared.texts.length === 0)
            return { result: { status: 'skipped', code: request.plan.attachments.length > 0 ? 'ATTACHMENTS_SKIPPED' : 'NOTHING_TO_SEND' }, sent: [] };
        const sent = [];
        for (const text of prepared.texts) {
            const outcome = await this.#sendOne(prepared.to, text, request.key);
            if (!outcome.ok)
                return { result: outcome.result, sent };
            if (outcome.timestamp !== null)
                sent.push(outcome.timestamp);
        }
        return { result: request.plan.attachments.length > 0 ? (0, index_js_1.sentResult)('ATTACHMENTS_SKIPPED') : (0, index_js_1.sentResult)(), sent };
    }
    async #sendOne(to, message, key) {
        await this.#space();
        const params = { ...(this.#o.accountParam ? { account: this.#o.account } : {}), recipient: [to], message };
        const interpreted = (0, failures_js_1.interpretSendReply)(await this.#o.transport.call({ method: 'send', params, timeoutMs: exports.SEND_TIMEOUT_MS }).catch(() => ({ ok: false, code: 'DISCONNECTED' })));
        if (!interpreted.ok)
            this.#report(interpreted, key);
        return interpreted;
    }
    /** The traces and the operator hand-off of a failed send: fixed words and the delivery key (a correlation id), never the challenge token. */
    #report(failed, key) {
        if (failed.result.code === failures_js_1.PROOF_REQUIRED)
            this.#o.onChallenge(failed.challenge);
        this.#o.tracer?.emit('conv.connector.send_failed', 'warn', { channel: this.#o.channel, reason: failed.result.code ?? 'FAILED', delivery: key });
    }
    async #space() {
        const now = this.#o.clock();
        const remaining = this.#lastSendAt === null ? 0 : this.#lastSendAt + this.#o.spacingMs - now;
        if (remaining > 0)
            await this.#o.wait(remaining);
        this.#lastSendAt = this.#o.clock();
    }
}
Object.defineProperty(exports, "SignalSender", { enumerable: true, get: function () { return SignalSender; } });
