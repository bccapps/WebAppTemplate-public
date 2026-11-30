"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Poller = exports.TelegramPollError = exports.MIN_SPACING_MS = exports.ALLOWED_UPDATES = exports.POLL_LIMIT = exports.POLL_TIMEOUT_SEC = void 0;
Object.defineProperty(exports, "freshUpdates", { enumerable: true, get: function () { return freshUpdates; } });
const failures_js_1 = require("./failures.js");
/** Seconds Telegram holds a `getUpdates` call open when nothing comes. */
exports.POLL_TIMEOUT_SEC = 25;
exports.POLL_LIMIT = 100;
/** The update kinds asked for. */
exports.ALLOWED_UPDATES = ['message', 'edited_message', 'callback_query'];
/** Between two polls that succeeded (the long poll already waits). */
exports.MIN_SPACING_MS = 1_000;
/** A failed poll: the message IS the code. */
class TelegramPollError extends Error {
    code;
    constructor(code) {
        super(code);
        this.name = 'TelegramPollError';
        this.code = code;
    }
}
Object.defineProperty(exports, "TelegramPollError", { enumerable: true, get: function () { return TelegramPollError; } });
function updateIdOf(update) {
    const id = typeof update === 'object' && update !== null ? update.update_id : undefined;
    return typeof id === 'number' && Number.isSafeInteger(id) && id >= 0 ? id : null;
}
/** The batch in `update_id` order, each id once, none below `offset`; entries with no usable id are dropped (never handed on unnamed). */
function freshUpdates(batch, offset) {
    const seen = new Set();
    const fresh = [];
    for (const update of batch) {
        const id = updateIdOf(update);
        if (id === null || (offset !== null && id < offset) || seen.has(id))
            continue;
        seen.add(id);
        fresh.push({ id, update });
    }
    return fresh.sort((a, b) => a.id - b.id).map((entry) => entry.update);
}
class Poller {
    #api;
    #channel;
    #tracer;
    #offset;
    #pending = null;
    #busy = false;
    #failures = 0;
    #last;
    #lastCode = null;
    constructor(options) {
        this.#api = options.api;
        this.#channel = options.channel;
        this.#tracer = options.tracer;
        this.#offset = options.offset ?? null;
    }
    /** The offset of the last `getUpdates` call: every update below it is confirmed to Telegram (the host may persist it). */
    get offset() {
        return this.#offset;
    }
    /**
     * Forgets the offset (and any batch waiting to be confirmed): the next `getUpdates` carries none. For a host that found the stored offset
     * stale: after a week without updates Telegram restarts its ids at a random number, possibly below the offset, and every update would be dropped.
     * Call it between two polls, once nothing is pending (an empty poll).
     */
    resetOffset() {
        this.#offset = null;
        this.#pending = null;
    }
    health() {
        const nextDelayMs = this.#failures === 0 ? exports.MIN_SPACING_MS : (0, failures_js_1.pollDelayMs)(this.#failures, this.#last);
        return { failures: this.#failures, lastCode: this.#lastCode, nextDelayMs };
    }
    /** One long poll; the decoded batch (an array of raw updates) or a `TelegramPollError`. Never two at once. */
    async poll() {
        if (this.#busy)
            throw new TelegramPollError('POLL_BUSY');
        this.#busy = true;
        try {
            return await this.#once();
        }
        finally {
            this.#busy = false;
        }
    }
    async #once() {
        if (this.#pending !== null) {
            this.#offset = this.#pending;
            this.#pending = null;
        }
        const payload = { timeout: exports.POLL_TIMEOUT_SEC, limit: exports.POLL_LIMIT, allowed_updates: [...exports.ALLOWED_UPDATES], ...(this.#offset === null ? {} : { offset: this.#offset }) };
        const outcome = await this.#api.call('getUpdates', payload, { lane: 'poll', timeoutMs: (exports.POLL_TIMEOUT_SEC + 15) * 1000 });
        if (!outcome.ok)
            return this.#fail(outcome);
        if (!Array.isArray(outcome.result))
            return this.#fail({ ok: false, status: 502, kind: 'OTHER' });
        this.#failures = 0;
        this.#last = undefined;
        this.#lastCode = null;
        const fresh = freshUpdates(outcome.result, this.#offset);
        const top = fresh.reduce((max, update) => Math.max(max, (updateIdOf(update) ?? -1) + 1), 0);
        if (top > 0)
            this.#pending = top;
        return fresh;
    }
    #fail(failure) {
        this.#failures += 1;
        this.#last = failure;
        this.#lastCode = (0, failures_js_1.pollCodeOf)(failure);
        this.#tracer?.emit('conv.connector.poll_failed', 'warn', { channel: this.#channel, reason: this.#lastCode, failures: this.#failures });
        throw new TelegramPollError(this.#lastCode);
    }
}
Object.defineProperty(exports, "Poller", { enumerable: true, get: function () { return Poller; } });
