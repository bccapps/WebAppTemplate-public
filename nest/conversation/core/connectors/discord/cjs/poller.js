"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DiscordPoller = exports.DiscordPollError = exports.MIN_SPACING_MS = exports.MAX_EVENTS = exports.POLL_WAIT_MS = void 0;
Object.defineProperty(exports, "backoffMs", { enumerable: true, get: function () { return backoffMs; } });
const messages_js_1 = require("./messages.js");
/** How long one poll waits for an event when none is buffered (ms). */
exports.POLL_WAIT_MS = 20_000;
/** Events handed on by one poll (the rest stay in the line's buffer). */
exports.MAX_EVENTS = 50;
/** Spacing of polls when all goes well (the poll itself waits). */
exports.MIN_SPACING_MS = 250;
const BACKOFF_BASE_MS = 5_000;
const BACKOFF_MAX_MS = 15 * 60_000;
/** A failed poll: `code` is a fixed word (`TOKEN_INVALID`, `GATEWAY_UNREACHABLE`…), the only thing `ingestPolled` keeps. */
class DiscordPollError extends Error {
    code;
    constructor(code) {
        super(code);
        this.name = 'DiscordPollError';
        this.code = code;
    }
}
Object.defineProperty(exports, "DiscordPollError", { enumerable: true, get: function () { return DiscordPollError; } });
/** The wait after `failures` failed polls in a row: 5 s, 10 s, 20 s… up to 15 minutes; never 0. */
function backoffMs(failures) {
    return Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** Math.max(0, Math.min(failures, 20) - 1));
}
class DiscordPoller {
    #line;
    #waitMs;
    #tracer;
    #busy = false;
    #failures = 0;
    #lastCode = null;
    constructor(line, waitMs, tracer) {
        this.#line = line;
        this.#waitMs = waitMs;
        this.#tracer = tracer;
    }
    health() {
        return { failures: this.#failures, lastCode: this.#lastCode, nextDelayMs: this.#failures === 0 ? exports.MIN_SPACING_MS : backoffMs(this.#failures) };
    }
    async poll() {
        if (this.#busy)
            throw new DiscordPollError('POLL_BUSY');
        this.#busy = true;
        try {
            const drained = await this.#line.drain({ max: exports.MAX_EVENTS, waitMs: this.#waitMs });
            if (!drained.ok)
                return this.#fail(drained.code);
            [this.#failures, this.#lastCode] = [0, null];
            if (drained.dropped > 0)
                this.#tracer?.emit('conv.connector.poll_issue', 'warn', { channel: 'discord', reason: 'EVENTS_DROPPED', dropped: drained.dropped });
            return { kind: messages_js_1.GATEWAY_BATCH, events: drained.events, dropped: drained.dropped };
        }
        finally {
            this.#busy = false;
        }
    }
    #fail(code) {
        this.#failures += 1;
        this.#lastCode = code;
        this.#tracer?.emit('conv.connector.poll_failed', 'warn', { channel: 'discord', reason: code, failures: this.#failures });
        throw new DiscordPollError(code);
    }
}
Object.defineProperty(exports, "DiscordPoller", { enumerable: true, get: function () { return DiscordPoller; } });
