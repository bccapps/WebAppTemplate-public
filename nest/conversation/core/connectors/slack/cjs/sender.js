"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SlackSender = void 0;
const index_js_1 = require("../../core/cjs/index.js");
const blocks_js_1 = require("./blocks.js");
const failures_js_1 = require("./failures.js");
const ids_js_1 = require("./ids.js");
const mrkdwn_js_1 = require("./mrkdwn.js");
const ACK_MAX_CHARS = 200;
/** Slack's name of `SEEN_EMOJI`. */
const SEEN_NAME = 'eyes';
/** The deadline of the notice of an acknowledged press: Slack wants the interaction answered within 3 s. */
const ACK_TIMEOUT_MS = 2_000;
const refused = (code) => ({ result: (0, index_js_1.failedResult)('permanent', code), sent: [] });
function isFailure(outcome) {
    return !outcome.ok;
}
/** The address, the thread and the messages, or the code of the first thing wrong with them. */
function prepare(request) {
    const { address, thread } = request.target;
    if (!(0, ids_js_1.isAddress)(address))
        return 'BAD_ADDRESS';
    if (thread !== undefined && !(0, ids_js_1.isTs)(thread))
        return 'BAD_THREAD';
    const messages = (0, blocks_js_1.buildMessages)(request.plan, request.buttons);
    return typeof messages === 'string' ? messages : { address, thread, messages };
}
function postPayload(channel, thread, message) {
    return {
        channel, ...(message.text === undefined ? {} : { text: message.text }), ...(message.blocks === undefined ? {} : { blocks: message.blocks }),
        mrkdwn: message.mrkdwn, parse: 'none', unfurl_links: false, unfurl_media: false, link_names: false, ...(thread === undefined ? {} : { thread_ts: thread }),
    };
}
/** `chat.update` replaces the whole message: the blocks are always sent (an empty list removes the old ones, buttons included). */
function updatePayload(at, message) {
    return { channel: at.channel, ts: at.ts, ...(message.text === undefined ? {} : { text: message.text }), blocks: message.blocks ?? [], parse: 'none', link_names: false };
}
/** The ref of the message Slack says it posted, or null when the answer does not name one. */
function postedRef(outcome) {
    if (!outcome.ok)
        return null;
    const { channel, ts } = outcome.body;
    return typeof channel === 'string' && (0, ids_js_1.isChannelId)(channel) && (0, ids_js_1.isTs)(ts) ? (0, ids_js_1.sentRefOf)(channel, ts) : null;
}
function locate(refs) {
    const located = refs.map(ids_js_1.parseSentRef);
    return located.length === 0 || located.some((at) => at === null) ? null : located;
}
class SlackSender {
    #api;
    #redact;
    constructor(api, redact) {
        this.#api = api;
        this.#redact = redact;
    }
    async send(request) {
        const prepared = prepare(request);
        if (typeof prepared === 'string')
            return refused(prepared);
        if (prepared.messages.length === 0)
            return { result: { status: 'skipped', code: 'NOTHING_TO_SEND' }, sent: [] };
        const sent = [];
        for (const message of prepared.messages) {
            const outcome = await this.#post(prepared.address, prepared.thread, message);
            if (isFailure(outcome))
                return { result: (0, failures_js_1.failureResult)(outcome), sent };
            const ref = postedRef(outcome);
            if (ref !== null)
                sent.push(ref);
        }
        return { result: request.plan.attachments.length > 0 ? (0, index_js_1.sentResult)('ATTACHMENTS_SKIPPED') : (0, index_js_1.sentResult)(), sent };
    }
    #post(channel, thread, message) {
        return this.#api.call('chat.postMessage', postPayload(channel, thread, message), { lane: 'send' });
    }
    async edit(request) {
        const prepared = prepare(request);
        if (typeof prepared === 'string')
            return refused(prepared);
        const previous = locate(request.previous);
        if (previous === null)
            return refused('BAD_PREVIOUS');
        if (prepared.messages.length === 0)
            return refused('NOTHING_TO_EDIT');
        return this.#redraw(prepared, previous);
    }
    /** Message *i* redraws `previous[i]`; messages in addition are posted after, the previous ones no longer needed are deleted. */
    async #redraw(prepared, previous) {
        const sent = [];
        const last = previous[previous.length - 1];
        for (const [index, message] of prepared.messages.entries()) {
            const at = previous[index];
            const outcome = at === undefined ? await this.#post(last?.channel ?? prepared.address, prepared.thread, message) : await this.#api.call('chat.update', updatePayload(at, message), { lane: 'send' });
            if (isFailure(outcome))
                return { result: (0, failures_js_1.failureResult)(outcome), sent };
            const ref = at === undefined ? postedRef(outcome) : (0, ids_js_1.sentRefOf)(at.channel, at.ts);
            if (ref !== null)
                sent.push(ref);
        }
        const leftover = await this.#dropAll(previous.slice(prepared.messages.length));
        return { result: leftover ?? (0, index_js_1.sentResult)('EDITED'), sent };
    }
    /** The messages go; null when all gone (or already gone), else the failure. */
    async #dropAll(located) {
        for (const at of located) {
            const outcome = await this.#api.call('chat.delete', { channel: at.channel, ts: at.ts }, { lane: 'send' });
            if (isFailure(outcome) && outcome.kind !== 'MESSAGE_GONE')
                return (0, failures_js_1.failureResult)(outcome);
        }
        return null;
    }
    async remove(request) {
        if (request.refs.length === 0)
            return { status: 'skipped', code: 'NOTHING_TO_DELETE' };
        const located = locate(request.refs);
        if (located === null)
            return (0, index_js_1.failedResult)('permanent', 'BAD_REF');
        return (await this.#dropAll(located)) ?? (0, index_js_1.sentResult)('DELETED');
    }
    /** The bot's « seen » reaction on its own messages (`reactions.add`: scope `reactions:write`, `MISSING_SCOPE` without it). */
    markSeen(request) {
        return (0, index_js_1.markEach)(request.refs, async (ref) => {
            const at = (0, ids_js_1.parseSentRef)(ref);
            if (at === null)
                return (0, index_js_1.failedResult)('permanent', 'BAD_REF');
            const outcome = await this.#api.call('reactions.add', { channel: at.channel, timestamp: at.ts, name: SEEN_NAME }, { lane: 'seen', timeoutMs: index_js_1.SEEN_TIMEOUT_MS });
            return isFailure(outcome) && outcome.kind !== 'ALREADY_MARKED' ? (0, failures_js_1.failureResult)(outcome) : (0, index_js_1.sentResult)();
        });
    }
    /**
     * The acknowledgement of a pressed button. The acknowledgement Slack requires (within 3 s) is the HTTP 200 the host gives
     * the interactivity request, not an API call: with no notice there is nothing to send (`skipped/ACK_IS_HTTP_200`); with a
     * `text` (masked by the connector's `Redactor`, escaped, at most 200 characters) it is posted as an ephemeral message to the
     * person who pressed, in the conversation of the press (`chat.postEphemeral`).
     */
    async acknowledge(origin, text) {
        const notice = text === undefined ? '' : (0, mrkdwn_js_1.cutSafe)((0, mrkdwn_js_1.escapePlain)(this.#redact(text)), ACK_MAX_CHARS);
        if (notice === '')
            return { status: 'skipped', code: 'ACK_IS_HTTP_200' };
        if (!(0, ids_js_1.isChannelId)(origin.channel) || !(0, ids_js_1.isUserId)(origin.user))
            return (0, index_js_1.failedResult)('permanent', 'BAD_ORIGIN');
        const outcome = await this.#api.call('chat.postEphemeral', { channel: origin.channel, user: origin.user, text: notice, mrkdwn: false, parse: 'none', link_names: false }, { lane: 'answer', timeoutMs: ACK_TIMEOUT_MS });
        return isFailure(outcome) ? (0, failures_js_1.failureResult)(outcome) : (0, index_js_1.sentResult)();
    }
}
Object.defineProperty(exports, "SlackSender", { enumerable: true, get: function () { return SlackSender; } });
