"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SignalPoller = exports.SignalPollError = exports.MIN_SPACING_MS = exports.MAX_LINE_CHARS = exports.POLL_WAIT_MS = void 0;
Object.defineProperty(exports, "decodeLines", { enumerable: true, get: function () { return decodeLines; } });
const failures_js_1 = require("./failures.js");
const updates_js_1 = require("./updates.js");
/** How long one poll waits for a message when none is buffered (ms). */
exports.POLL_WAIT_MS = 20_000;
/** A line longer than this (UTF-16 units) is skipped whatever the transport allowed. */
exports.MAX_LINE_CHARS = 256 * 1024;
/** Spacing of polls when all goes well (the poll itself waits, this only avoids a tight loop on a transport that does not). */
exports.MIN_SPACING_MS = 250;
/** A failed poll: `code` is a fixed word (`DAEMON_UNREACHABLE`, `ENDPOINT_UNSAFE`, `POLL_BUSY`), the only thing `ingestPolled` keeps. */
class SignalPollError extends Error {
    code;
    constructor(code) {
        super(code);
        this.name = 'SignalPollError';
        this.code = code;
    }
}
Object.defineProperty(exports, "SignalPollError", { enumerable: true, get: function () { return SignalPollError; } });
/** Decodes the lines: the parsed notifications, and how many could not be read (not JSON, too long, not an object). */
function decodeLines(lines) {
    const notifications = [];
    let skipped = 0;
    for (const line of lines.slice(0, updates_js_1.MAX_NOTIFICATIONS)) {
        try {
            const parsed = line.length > exports.MAX_LINE_CHARS ? undefined : JSON.parse(line);
            if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed))
                notifications.push(parsed);
            else
                skipped += 1;
        }
        catch {
            skipped += 1;
        }
    }
    return { notifications, skipped };
}
/** What a transport answered to `drain`, checked (a host's own transport is not trusted to keep its type): the lines and the loss count, or a fixed failure word. */
function readDrain(value) {
    if (typeof value !== 'object' || value === null)
        return { code: 'DAEMON_UNREACHABLE' };
    const { ok, code, lines, dropped } = value;
    if (ok !== true)
        return { code: (0, failures_js_1.pollCodeOf)(code === 'UNSAFE_ENDPOINT' ? 'UNSAFE_ENDPOINT' : 'UNREACHABLE') };
    if (!Array.isArray(lines))
        return { code: 'DAEMON_UNREACHABLE' };
    const lost = typeof dropped === 'number' && Number.isFinite(dropped) ? Math.max(0, Math.floor(dropped)) : 0;
    return { lines: lines.filter((line) => typeof line === 'string'), dropped: lost };
}
class SignalPoller {
    #o;
    #busy = false;
    #failures = 0;
    #lastCode = null;
    #mismatched = 0;
    constructor(options) {
        this.#o = options;
    }
    health() {
        return { failures: this.#failures, lastCode: this.#lastCode, nextDelayMs: this.#failures === 0 ? exports.MIN_SPACING_MS : (0, failures_js_1.backoffMs)(this.#failures) };
    }
    /** Notifications dropped for naming another account than the expected one, since construction. */
    accountMismatches() {
        return this.#mismatched;
    }
    async poll() {
        if (this.#busy)
            throw new SignalPollError('POLL_BUSY');
        this.#busy = true;
        try {
            return await this.#once();
        }
        finally {
            this.#busy = false;
        }
    }
    async #once() {
        let drained;
        try {
            drained = await this.#o.transport.drain({ maxLines: updates_js_1.MAX_NOTIFICATIONS, waitMs: this.#o.waitMs });
        }
        catch {
            return this.#fail('DAEMON_UNREACHABLE');
        }
        const read = readDrain(drained);
        if ('code' in read)
            return this.#fail(read.code);
        const { notifications, skipped } = decodeLines(read.lines);
        const mismatched = this.#countMismatches(notifications);
        if (mismatched > 0) {
            this.#mismatched += mismatched;
            return this.#fail('ACCOUNT_MISMATCH');
        }
        this.#failures = 0;
        this.#lastCode = null;
        return { kind: updates_js_1.BATCH_KIND, notifications, skipped: skipped + Math.max(0, read.lines.length - updates_js_1.MAX_NOTIFICATIONS), dropped: read.dropped };
    }
    /** How many notifications name an account other than the expected one (0 without an expected account). */
    #countMismatches(notifications) {
        const { expectedAccount } = this.#o;
        if (expectedAccount === undefined)
            return 0;
        return notifications.filter((notification) => {
            const account = (0, updates_js_1.daemonAccountOf)(notification);
            return account !== undefined && account !== expectedAccount;
        }).length;
    }
    #fail(code) {
        this.#failures += 1;
        this.#lastCode = code;
        this.#o.tracer?.emit('conv.connector.poll_failed', 'warn', { channel: this.#o.channel, reason: code, failures: this.#failures });
        throw new SignalPollError(code);
    }
}
Object.defineProperty(exports, "SignalPoller", { enumerable: true, get: function () { return SignalPoller; } });
