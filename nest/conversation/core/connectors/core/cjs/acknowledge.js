"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_ACK_TIMEOUT_MS = exports.DEFAULT_ACK_TIMEOUT_MS = void 0;
Object.defineProperty(exports, "acknowledgePress", { enumerable: true, get: function () { return acknowledgePress; } });
const delivery_js_1 = require("./delivery.js");
const redaction_js_1 = require("./redaction.js");
/** The wait for an acknowledgement, ms: under the 3 s of Slack and Discord with room for the host's own latency. */
exports.DEFAULT_ACK_TIMEOUT_MS = 2_000;
/** The longest wait an acknowledgement may be given, ms (Slack and Discord answer within 3 s: beyond, the press has failed anyway). */
exports.MAX_ACK_TIMEOUT_MS = 10_000;
/** Runs `work` against a deadline: its result, or a transient `ACK_TIMEOUT` (the late result is dropped). */
async function within(work, timeoutMs) {
    let timer;
    const expired = new Promise((resolve) => {
        timer = setTimeout(() => resolve((0, delivery_js_1.failedResult)('transient', 'ACK_TIMEOUT')), timeoutMs);
    });
    try {
        return await Promise.race([work, expired]);
    }
    finally {
        clearTimeout(timer);
    }
}
function deadlineOf(timeoutMs) {
    if (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs))
        return exports.DEFAULT_ACK_TIMEOUT_MS;
    return Math.min(Math.max(timeoutMs, 1), exports.MAX_ACK_TIMEOUT_MS);
}
/**
 * `connector.acknowledge(origin, text)` under a deadline. A connector without `acknowledge` gives `skipped/NOT_SUPPORTED`;
 * one that throws or rejects (or a redactor that throws) `failed/transient/ACK_FAILED`; one that does not answer in time `failed/transient/ACK_TIMEOUT`;
 * anything it answers is made contract-safe (`sanitizeResult`). The notice is masked here before the connector sees it.
 */
async function acknowledgePress(connector, origin, options = {}) {
    if (connector.acknowledge === undefined)
        return { status: 'skipped', code: 'NOT_SUPPORTED' };
    const redact = options.redactor ?? redaction_js_1.maskKnownSecrets;
    try {
        const text = options.text === undefined ? undefined : redact(options.text);
        const answered = await within(connector.acknowledge(origin, text), deadlineOf(options.timeoutMs));
        return (0, delivery_js_1.sanitizeResult)(answered, redact);
    }
    catch {
        return (0, delivery_js_1.failedResult)('transient', 'ACK_FAILED');
    }
}
