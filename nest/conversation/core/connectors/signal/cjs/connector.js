"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SignalConnector = exports.MIN_SEND_SPACING_MS = exports.DEFAULT_SEND_SPACING_MS = exports.MAX_QUEUED = void 0;
const files_js_1 = require("./files.js");
const index_js_1 = require("../../core/cjs/index.js");
const accountGuard_js_1 = require("./accountGuard.js");
const failures_js_1 = require("./failures.js");
const ids_js_1 = require("./ids.js");
const poller_js_1 = require("./poller.js");
const sender_js_1 = require("./sender.js");
const transport_js_1 = require("./transport.js");
const updates_js_1 = require("./updates.js");
/** Deliveries waiting for the account: beyond, a delivery is refused (`QUEUE_FULL`, transient) rather than queued for ever. */
exports.MAX_QUEUED = 50;
/** Default spacing between two sends, ms: an unofficial client that bursts is what Signal rate-limits. */
exports.DEFAULT_SEND_SPACING_MS = 1_000;
/** The smallest spacing accepted, ms: a connector that may send faster than this is the burst Signal limits (the constructor throws below it). */
exports.MIN_SEND_SPACING_MS = 250;
const defaultWait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** The options of the account check and the challenge hooks (errors never echo a value). */
function checkedHooks(options) {
    if (options.expectedAccount !== undefined && !(0, ids_js_1.isPhoneNumber)(options.expectedAccount))
        throw new Error('SignalConnector: expectedAccount is a phone number in E.164 form');
    if (options.expectedAccount !== undefined && options.multiAccount === true)
        throw new Error('SignalConnector: expectedAccount and multiAccount exclude each other (a multi-account daemon serves other accounts)');
    if (options.accountGuard !== undefined && !(options.accountGuard instanceof accountGuard_js_1.SignalAccountGuard))
        throw new Error('SignalConnector: accountGuard is a SignalAccountGuard');
    if (options.initialChallenge !== undefined && typeof options.initialChallenge !== 'boolean')
        throw new Error('SignalConnector: initialChallenge is a boolean');
    if (options.onChallenge !== undefined && typeof options.onChallenge !== 'function')
        throw new Error('SignalConnector: onChallenge is a function');
}
function checked(options) {
    checkedHooks(options);
    if (options.acceptUnofficialRisk !== true)
        throw new Error('SignalConnector: unofficial access: set acceptUnofficialRisk: true to say you accept that a number registered with signal-cli may be banned by Signal');
    if (!(0, transport_js_1.isSignalTransport)(options.transport))
        throw new Error('SignalConnector: transport is an object with call() and drain()');
    if (!(0, ids_js_1.isPhoneNumber)(options.account))
        throw new Error('SignalConnector: account is a phone number in E.164 form');
    if (!(0, ids_js_1.isInstanceLabel)(options.instance))
        throw new Error('SignalConnector: instance is a label of 1-64 [A-Za-z0-9_.:-], never a phone number (no run of 7 digits)');
    if ((0, ids_js_1.uuidOf)(options.selfUuid) === null)
        throw new Error('SignalConnector: selfUuid is required: the UUID (ACI) of the bot account');
    const spacing = options.sendSpacingMs;
    if (spacing !== undefined && !(typeof spacing === 'number' && Number.isFinite(spacing) && spacing >= exports.MIN_SEND_SPACING_MS))
        throw new Error(`SignalConnector: sendSpacingMs is a finite number of at least ${exports.MIN_SEND_SPACING_MS}`);
}
class SignalConnector {
    channel = 'signal';
    profile = 'signal';
    instance;
    experimental = true;
    #account;
    #selfUuid;
    #multiAccount;
    #poller;
    #sender;
    #files;
    #queue = new index_js_1.SerialQueue(exports.MAX_QUEUED);
    #clock;
    #onChallenge;
    #guard;
    #tracer;
    #challenge = null;
    #callbackErrors = 0;
    constructor(options) {
        checked(options);
        this.instance = options.instance;
        this.#account = options.account;
        this.#selfUuid = (0, ids_js_1.uuidOf)(options.selfUuid) ?? options.selfUuid;
        this.#multiAccount = options.multiAccount === true;
        this.#clock = options.clock ?? Date.now;
        this.#onChallenge = options.onChallenge;
        this.#guard = options.accountGuard ?? new accountGuard_js_1.SignalAccountGuard();
        this.#tracer = options.tracer;
        if (options.initialChallenge === true)
            this.#challenge = { at: this.#clock() };
        this.#poller = new poller_js_1.SignalPoller({
            transport: options.transport, channel: this.channel, waitMs: options.pollWaitMs ?? poller_js_1.POLL_WAIT_MS, guard: this.#guard,
            ...(options.expectedAccount === undefined ? {} : { expectedAccount: options.expectedAccount }), ...(options.tracer === undefined ? {} : { tracer: options.tracer }),
        });
        this.#sender = new sender_js_1.SignalSender({
            transport: options.transport, account: options.account, accountParam: options.accountParam ?? true, channel: this.channel,
            spacingMs: options.sendSpacingMs ?? exports.DEFAULT_SEND_SPACING_MS, wait: options.wait ?? defaultWait, clock: this.#clock,
            onChallenge: (token) => this.#setChallenge({ ...(token === undefined ? {} : { token }), at: this.#clock() }),
            selfUuid: this.#selfUuid, ...(options.tracer === undefined ? {} : { tracer: options.tracer }),
        });
        this.#files = new files_js_1.SignalFiles({ transport: options.transport, account: options.account, accountParam: options.accountParam ?? true, selfUuid: this.#selfUuid });
    }
    /** The bytes of an audio a person sent (`InboundEvent.input.ref`), asked from the daemon. Never throws. */
    fetchAttachment(ref, options) {
        return this.#files.fetch(ref, options);
    }
    /** Poll state for a settings page: failures in a row, the fixed word of the last, the wait before the next poll. */
    pollHealth() {
        return this.#poller.health();
    }
    /** Counters: dropped account mismatches, failed `onChallenge` calls. */
    diagnostics() {
        return { accountMismatches: this.#poller.accountMismatches(), challengeCallbackErrors: this.#callbackErrors };
    }
    /** Sets or ends the challenge; `onChallenge` hears of a CHANGE of state only (a second `PROOF_REQUIRED` while one is pending only renews it). */
    #setChallenge(next) {
        const changed = (this.#challenge === null) !== (next === null);
        this.#challenge = next;
        if (changed)
            this.#notify(next !== null);
    }
    /** The host's hook: never throws into the connector, a failure (thrown or rejected) is counted. */
    #notify(active) {
        const count = () => void (this.#callbackErrors += 1);
        try {
            const outcome = this.#onChallenge?.(active);
            if (outcome instanceof Promise)
                outcome.catch(count);
        }
        catch {
            count();
        }
    }
    /**
     * OPERATOR ONLY. The captcha challenge the daemon last asked for (`PROOF_REQUIRED`), or null: pass its token to
     * `signal-cli submitRateLimitChallenge --challenge <token> --captcha <signalcaptcha://…>`. It is a credential-like value: show it to
     * an operator on a protected screen, never log it. Not part of any result, trace or serialisation of the connector. A
     * `PROOF_REQUIRED` answer WITHOUT a token blocks the account just the same (`token` absent): the object is there, the
     * operator solves the challenge by other means and calls `clearChallenge()`.
     */
    pendingChallenge() {
        return this.#challenge;
    }
    /**
     * OPERATOR ONLY, and the ONLY way a challenge ends: a later success does not clear it. While a challenge is pending, `execute` gives
     * up every delivery as `unauthorized/PROOF_REQUIRED` WITHOUT calling the daemon (hammering a blocked account only deepens the
     * limit); the host resends them after this call. Call it once the operator solved (or gave up) the challenge.
     */
    clearChallenge() {
        this.#setChallenge(null);
    }
    /** The daemon pushes to a local socket; nothing reaches this connector over HTTP. Refused before any read. */
    verifyWebhook(_request) {
        return { ok: false, code: 'NOT_SUPPORTED' };
    }
    poll() {
        return this.#poller.poll();
    }
    parseUpdate(update, context) {
        if (!(0, index_js_1.isVerified)(update))
            throw new Error('parseUpdate: unverified update');
        const site = { channel: this.channel, profile: this.profile, instance: this.instance, account: this.#account, selfUuid: this.#selfUuid, multiAccount: this.#multiAccount };
        // The account check is done: the daemon's number (`daemonAccount`) leaves no update that goes to a host handler.
        return (0, updates_js_1.parseSignalBody)(update.body, site, context).map(({ daemonAccount: _account, ...rest }) => rest);
    }
    /**
     * A pending challenge, or a daemon seen speaking as another account, gives the delivery up before the daemon is called; the decision is taken when its
     * turn comes in the queue.
     */
    #send(request) {
        if (this.#challenge !== null)
            return Promise.resolve({ result: (0, index_js_1.failedResult)('unauthorized', failures_js_1.PROOF_REQUIRED), sent: [] });
        if (!this.#guard.mismatched)
            return this.#sender.send(request);
        this.#tracer?.emit('conv.connector.send_failed', 'warn', { channel: this.channel, reason: poller_js_1.ACCOUNT_MISMATCH, delivery: request.key });
        return Promise.resolve({ result: (0, index_js_1.failedResult)('unauthorized', poller_js_1.ACCOUNT_MISMATCH), sent: [] });
    }
    /** Never throws (a bug is a transient failure the core relaunches). */
    async execute(request) {
        try {
            const outcome = await this.#queue.run(() => this.#send(request));
            return outcome === index_js_1.QUEUE_FULL ? { result: (0, index_js_1.failedResult)('transient', 'QUEUE_FULL'), sent: [] } : outcome;
        }
        catch {
            return { result: (0, index_js_1.failedResult)('transient', 'SIGNAL_ERROR'), sent: [] };
        }
    }
}
Object.defineProperty(exports, "SignalConnector", { enumerable: true, get: function () { return SignalConnector; } });
