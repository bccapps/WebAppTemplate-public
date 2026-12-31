"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DiscordSender = exports.SUPPRESS_NOTIFICATIONS = void 0;
const index_js_1 = require("../../core/cjs/index.js");
const blocks_js_1 = require("./blocks.js");
const failures_js_1 = require("./failures.js");
const ids_js_1 = require("./ids.js");
const md_js_1 = require("./md.js");
const ACK_MAX_CHARS = 2000;
/** The deadline of the notice of an acknowledged press: Discord wants the interaction answered within 3 s. */
const ACK_TIMEOUT_MS = 2_000;
/** An interaction token lives 15 minutes: past 14 the follow-up is not tried. */
const INTERACTION_TTL_MS = 14 * 60_000;
/** Users whose direct message channel is remembered (a DM channel with a user never changes; the oldest is forgotten first). */
const DM_CACHE_MAX = 500;
const TYPING_TIMEOUT_MS = 4_000;
/** The deadline of a message that carries files. */
const UPLOAD_TIMEOUT_MS = 60_000;
const NO_MENTIONS = { parse: [] };
const EPHEMERAL = 64;
const SUPPRESS_EMBEDS = 4;
/** `SUPPRESS_NOTIFICATIONS`: no push nor desktop notification (what `@silent` does in the client). */
exports.SUPPRESS_NOTIFICATIONS = 4096;
const refused = (code) => ({ result: (0, index_js_1.failedResult)('permanent', code), sent: [] });
function isFailure(outcome) {
    return !outcome.ok;
}
/** The address, the thread and the messages, or the code of the first thing wrong with them. */
function prepare(request) {
    const { address, thread } = request.target;
    if ((0, ids_js_1.parseAddress)(address) === null)
        return 'BAD_ADDRESS';
    if (thread !== undefined && !(0, ids_js_1.isSnowflake)(thread))
        return 'BAD_THREAD';
    const messages = (0, blocks_js_1.buildMessages)(request.plan, request.buttons);
    return typeof messages === 'string' ? messages : { address, thread, messages };
}
function createPayload(message, silent = false) {
    const flags = (message.suppressEmbeds ? SUPPRESS_EMBEDS : 0) | (silent ? exports.SUPPRESS_NOTIFICATIONS : 0);
    return {
        ...(message.content === undefined ? {} : { content: message.content }),
        ...(message.embeds === undefined || message.embeds.length === 0 ? {} : { embeds: message.embeds }),
        ...(message.components === undefined || message.components.length === 0 ? {} : { components: message.components }),
        allowed_mentions: NO_MENTIONS,
        ...(flags === 0 ? {} : { flags }),
    };
}
/** `PATCH` replaces what it is given and keeps the rest: content, embeds, components and flags are always sent (null / [] / 0 clear). */
function editPayload(message) {
    return {
        content: message.content ?? null, embeds: message.embeds ?? [], components: message.components ?? [],
        allowed_mentions: NO_MENTIONS, flags: message.suppressEmbeds ? SUPPRESS_EMBEDS : 0,
    };
}
/** The ref of the message Discord says it posted, or null when the answer does not name one. */
function postedRef(outcome, channel) {
    if (!outcome.ok)
        return null;
    const { id, channel_id: answered } = outcome.body;
    return (0, ids_js_1.isSnowflake)(id) ? (0, ids_js_1.sentRefOf)((0, ids_js_1.isSnowflake)(answered) ? answered : channel, id) : null;
}
function locate(refs) {
    const located = refs.map(ids_js_1.parseSentRef);
    return located.length === 0 || located.some((at) => at === null) ? null : located;
}
class DiscordSender {
    #api;
    #redact;
    #application;
    #clock;
    #files;
    #dms = new Map();
    constructor(api, redact, application, clock, files) {
        this.#api = api;
        this.#redact = redact;
        this.#application = application;
        this.#clock = clock;
        this.#files = files;
    }
    /** The channel to post to: the thread when given, the address when it is a channel, else the DM Discord opens (or returns) with the user, remembered per user. */
    async #channelOf(address, thread) {
        if (thread !== undefined)
            return thread;
        const parsed = (0, ids_js_1.parseAddress)(address);
        if (parsed === null)
            return (0, index_js_1.failedResult)('permanent', 'BAD_ADDRESS');
        if (parsed.kind === 'channel')
            return parsed.id;
        const known = this.#dms.get(parsed.id);
        if (known !== undefined)
            return known;
        const opened = await this.#api.openDm(parsed.id);
        if (isFailure(opened))
            return (0, failures_js_1.failureResult)(opened, this.#clock());
        if (!(0, ids_js_1.isSnowflake)(opened.body.id))
            return (0, index_js_1.failedResult)('permanent', 'DM_OPEN_FAILED');
        this.#rememberDm(parsed.id, opened.body.id);
        return opened.body.id;
    }
    #rememberDm(user, channel) {
        if (this.#dms.size >= DM_CACHE_MAX)
            this.#dms.delete(this.#dms.keys().next().value ?? '');
        this.#dms.set(user, channel);
    }
    /** A failed post to a remembered DM: the channel may be gone, the next send opens it again. */
    #forgetDm(address) {
        const parsed = (0, ids_js_1.parseAddress)(address);
        if (parsed?.kind === 'user')
            this.#dms.delete(parsed.id);
    }
    async send(request) {
        const prepared = prepare(request);
        if (typeof prepared === 'string')
            return refused(prepared);
        const attachments = this.#files.sends ? request.plan.attachments : [];
        if (prepared.messages.length === 0 && attachments.length === 0)
            return { result: { status: 'skipped', code: 'NOTHING_TO_SEND' }, sent: [] };
        const problem = this.#files.problem(attachments);
        if (problem !== null)
            return refused(problem);
        const silent = request.target.silent === true;
        const bodies = await this.#files.prepare(attachments, silent ? exports.SUPPRESS_NOTIFICATIONS : 0);
        if (!Array.isArray(bodies))
            return { result: bodies, sent: [] };
        const channel = await this.#channelOf(prepared.address, prepared.thread);
        if (typeof channel !== 'string')
            return { result: channel, sent: [] };
        const posts = [...prepared.messages.map((message) => () => this.#api.createMessage(channel, createPayload(message, silent))), ...this.#uploads(channel, bodies)];
        const outcome = await this.#postAll(posts, channel, prepared.address);
        const skipped = outcome.result.status === 'sent' && request.plan.attachments.length > attachments.length;
        return skipped ? { ...outcome, result: (0, index_js_1.sentResult)('ATTACHMENTS_SKIPPED') } : outcome;
    }
    /** Files already in hand, sent on their own (a voice answer, a picture); refused before any call when one is empty or too large. */
    async sendFiles(target, files) {
        if ((0, ids_js_1.parseAddress)(target.address) === null)
            return refused('BAD_ADDRESS');
        if (target.thread !== undefined && !(0, ids_js_1.isSnowflake)(target.thread))
            return refused('BAD_THREAD');
        const bodies = this.#files.bodies(files, target.silent === true ? exports.SUPPRESS_NOTIFICATIONS : 0);
        if (!Array.isArray(bodies))
            return { result: bodies, sent: [] };
        if (bodies.length === 0)
            return { result: { status: 'skipped', code: 'NOTHING_TO_SEND' }, sent: [] };
        const channel = await this.#channelOf(target.address, target.thread);
        return typeof channel === 'string' ? this.#postAll(this.#uploads(channel, bodies), channel, target.address) : { result: channel, sent: [] };
    }
    /** « The bot is typing » at `target`. */
    async typing(target) {
        if (target.thread !== undefined && !(0, ids_js_1.isSnowflake)(target.thread))
            return (0, index_js_1.failedResult)('permanent', 'BAD_THREAD');
        const channel = await this.#channelOf(target.address, target.thread);
        if (typeof channel !== 'string')
            return channel;
        const outcome = await this.#api.typing(channel, TYPING_TIMEOUT_MS);
        if (!isFailure(outcome))
            return (0, index_js_1.sentResult)();
        this.#forgetDm(target.address);
        return (0, failures_js_1.failureResult)(outcome, this.#clock());
    }
    /** The bot's « seen » reaction on its own messages, each named with its channel by its ref. */
    markSeen(request) {
        return (0, index_js_1.markEach)(request.refs, async (ref) => {
            const at = (0, ids_js_1.parseSentRef)(ref);
            if (at === null)
                return (0, index_js_1.failedResult)('permanent', 'BAD_REF');
            const outcome = await this.#api.react(at.channel, at.message, index_js_1.SEEN_EMOJI, index_js_1.SEEN_TIMEOUT_MS);
            return isFailure(outcome) ? (0, failures_js_1.failureResult)(outcome, this.#clock()) : (0, index_js_1.sentResult)();
        });
    }
    #uploads(channel, bodies) {
        return bodies.map((body) => () => this.#api.createMessageWithFiles(channel, body, UPLOAD_TIMEOUT_MS));
    }
    /** The messages posted one after the other; the first failure stops them and forgets a remembered DM, the refs sent so far come back with it. */
    async #postAll(posts, channel, address) {
        const sent = [];
        for (const post of posts) {
            const outcome = await post();
            if (isFailure(outcome)) {
                this.#forgetDm(address);
                return { result: (0, failures_js_1.failureResult)(outcome, this.#clock()), sent };
            }
            const ref = postedRef(outcome, channel);
            if (ref !== null)
                sent.push(ref);
        }
        return { result: (0, index_js_1.sentResult)(), sent };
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
        return this.#redraw(prepared.messages, previous);
    }
    /** Message *i* redraws `previous[i]`; messages in addition are posted after, in the last one's channel; the previous ones no longer needed are deleted. */
    async #redraw(messages, previous) {
        const sent = [];
        const last = previous[previous.length - 1];
        for (const [index, message] of messages.entries()) {
            const at = previous[index];
            const channel = at?.channel ?? last?.channel ?? '';
            const outcome = at === undefined ? await this.#api.createMessage(channel, createPayload(message)) : await this.#api.editMessage(at.channel, at.message, editPayload(message));
            if (isFailure(outcome))
                return { result: (0, failures_js_1.failureResult)(outcome, this.#clock()), sent };
            const ref = at === undefined ? postedRef(outcome, channel) : (0, ids_js_1.sentRefOf)(at.channel, at.message);
            if (ref !== null)
                sent.push(ref);
        }
        const leftover = await this.#dropAll(previous.slice(messages.length));
        return { result: leftover ?? (0, index_js_1.sentResult)('EDITED'), sent };
    }
    /** The messages go; null when all gone (or already gone), else the failure. */
    async #dropAll(located) {
        for (const at of located) {
            const outcome = await this.#api.deleteMessage(at.channel, at.message);
            if (isFailure(outcome) && outcome.kind !== 'MESSAGE_GONE')
                return (0, failures_js_1.failureResult)(outcome, this.#clock());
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
    /**
     * The acknowledgement of a pressed button. The acknowledgement Discord requires (within 3 s) is the HTTP answer the host gives
     * the interaction request (`{"type":6}`, answers.ts), not an API call: with no notice there is nothing to send
     * (`skipped/ACK_IS_HTTP_RESPONSE`); with a `text` (masked by the connector's `Redactor`, escaped, at most 2000 characters) it is
     * an ephemeral follow-up of the interaction, only the person who pressed sees it. It needs the interaction token the press
     * origin carries in its secret slot (`NO_FOLLOWUP` for an origin rebuilt from JSON or structured-cloned) and an interaction under 14 minutes old.
     */
    async acknowledge(origin, text) {
        const notice = text === undefined ? '' : (0, md_js_1.cutSafe)((0, md_js_1.escapeMarkdown)(this.#redact(text)), ACK_MAX_CHARS).trim();
        if (notice === '')
            return { status: 'skipped', code: 'ACK_IS_HTTP_RESPONSE' };
        const { interaction, application } = origin;
        const token = (0, index_js_1.pressSecretOf)(origin);
        if (token === undefined)
            return { status: 'skipped', code: 'NO_FOLLOWUP' };
        const created = (0, ids_js_1.snowflakeMs)(interaction);
        if (!(0, ids_js_1.isInteractionToken)(token) || created === null || application !== this.#application)
            return (0, index_js_1.failedResult)('permanent', 'BAD_ORIGIN');
        if (this.#clock() - created > INTERACTION_TTL_MS)
            return (0, index_js_1.failedResult)('permanent', 'INTERACTION_EXPIRED');
        const outcome = await this.#api.followup(token, { content: notice, flags: EPHEMERAL, allowed_mentions: NO_MENTIONS }, ACK_TIMEOUT_MS);
        return isFailure(outcome) ? (0, failures_js_1.failureResult)(outcome, this.#clock()) : (0, index_js_1.sentResult)();
    }
}
Object.defineProperty(exports, "DiscordSender", { enumerable: true, get: function () { return DiscordSender; } });
