"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
Object.defineProperty(exports, "classifySend", { enumerable: true, get: function () { return classifySend; } });
Object.defineProperty(exports, "executeEmail", { enumerable: true, get: function () { return executeEmail; } });
const index_js_1 = require("../../core/cjs/index.js");
const compose_js_1 = require("./compose.js");
/** The class and code of a failed send: the SMTP reply code when the adapter gave one, else the kind of error. */
function classifySend(result) {
    const code = result.responseCode;
    if (code === 429)
        return (0, index_js_1.failedResult)('rateLimited', 'SMTP_429');
    if (code === 530 || code === 534 || code === 535 || code === 538)
        return (0, index_js_1.failedResult)('unauthorized', 'SMTP_AUTH');
    if (code !== undefined && Number.isInteger(code) && code >= 400 && code < 600)
        return (0, index_js_1.failedResult)(code < 500 ? 'transient' : 'permanent', `SMTP_${code}`);
    if (typeof result.error === 'string' && /disabled|not configured/i.test(result.error))
        return (0, index_js_1.failedResult)('permanent', 'SENDER_NOT_CONFIGURED');
    return (0, index_js_1.failedResult)('transient', 'SEND_FAILED');
}
function trace(config, request, result, links) {
    const fields = { channel: 'email', delivery: request.key, attachments: request.plan.attachments.length, actions: links };
    if (result.status === 'sent')
        config.tracer?.emit('conv.connector.email_sent', 'info', fields);
    else
        config.tracer?.emit('conv.connector.email_failed', 'warn', { ...fields, reason: result.code ?? 'UNKNOWN', failure: result.failure ?? 'UNKNOWN' });
}
async function send(config, request) {
    const composed = (0, compose_js_1.composeEmail)(config, request);
    if (!composed.ok)
        return { outcome: { result: (0, index_js_1.failedResult)(composed.failure, composed.code), sent: [] }, links: 0 };
    const { to, subject, html, options, links } = composed.value;
    const sent = await config.sender.sendEmail(to, subject, html, options);
    if (sent.success === true)
        return { outcome: { result: (0, index_js_1.sentResult)(), sent: [options.messageId] }, links };
    return { outcome: { result: classifySend(sent), sent: [] }, links };
}
/** `execute` of the connector: one plan, one e-mail. */
async function executeEmail(config, request) {
    try {
        const { outcome, links } = await send(config, request);
        trace(config, request, outcome.result, links);
        return outcome;
    }
    catch {
        const outcome = { result: (0, index_js_1.failedResult)('transient', 'SENDER_THREW'), sent: [] };
        trace(config, request, outcome.result, 0);
        return outcome;
    }
}
