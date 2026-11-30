"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
Object.defineProperty(exports, "interactionNotices", { enumerable: true, get: function () { return interactionNotices; } });
Object.defineProperty(exports, "refusalAnswer", { enumerable: true, get: function () { return refusalAnswer; } });
Object.defineProperty(exports, "answerOf", { enumerable: true, get: function () { return answerOf; } });
Object.defineProperty(exports, "interactionAnswer", { enumerable: true, get: function () { return interactionAnswer; } });
const index_js_1 = require("../../core/cjs/index.js");
const md_js_1 = require("./md.js");
const EPHEMERAL = 64;
const CALLBACK_MESSAGE = 4;
const CALLBACK_DEFERRED_UPDATE = 6;
const MAX_NOTICE = 2000;
function prepared(text, what) {
    const notice = (0, md_js_1.cutSafe)((0, md_js_1.escapeMarkdown)(text.trim()), MAX_NOTICE);
    if (notice === '')
        throw new Error(`interactionNotices: the ${what} notice must not be blank`);
    return notice;
}
/** Prepares the host's two ephemeral sentences (a setup error when one is blank: Discord refuses an empty message). */
function interactionNotices(received, refused) {
    return { received: prepared(received, 'received'), refused: prepared(refused, 'refused') };
}
const JSON_TYPE = 'application/json';
const answer = (body) => ({ status: 200, contentType: JSON_TYPE, body: JSON.stringify(body) });
const ephemeral = (content) => answer({ type: CALLBACK_MESSAGE, data: { content, flags: EPHEMERAL, allowed_mentions: { parse: [] } } });
/** The answer to a pressed button: received, the message stays as it is. */
const PRESS_ANSWER = Object.freeze(answer({ type: CALLBACK_DEFERRED_UPDATE }));
/** The status of a refused request: 401 for anything about the signature (the one Discord asks for), 413, 405, else 400. */
function refusalAnswer(code) {
    const status = code === 'MISSING_SIGNATURE' || code === 'BAD_SIGNATURE' || code === 'STALE_TIMESTAMP' ? 401 : code === 'TOO_LARGE' ? 413 : code === 'BAD_METHOD' ? 405 : 400;
    return { status, contentType: 'text/plain', body: '' };
}
/**
 * What one parsed interaction is answered, to put on `ParsedUpdate.answer`: the deferred update for a press, an ephemeral message
 * for a command (`received`) or an ignored interaction (`refused`) when the host gave its `notices`; undefined for the handshake
 * (the framework answers it) and, without notices, for the two that need the host's words.
 */
function answerOf(update, notices) {
    if (update.type === 'handshake')
        return undefined;
    if (update.type === 'press')
        return PRESS_ANSWER;
    if (notices === undefined)
        return undefined;
    return ephemeral(update.type === 'inbound' ? notices.received : notices.refused);
}
/** The answer to an accepted request, from what `ingestWebhook` parsed out of it (the update's own `answer` first, `notices` for what it lacks). */
function interactionAnswer(updates, notices) {
    const [update] = updates;
    const carried = update === undefined ? undefined : (0, index_js_1.httpAnswerOf)([update]);
    const chosen = carried ?? (update === undefined ? undefined : answerOf(update, notices)) ?? ephemeral(notices.refused);
    return { status: chosen.status, contentType: chosen.contentType ?? JSON_TYPE, body: chosen.body ?? '' };
}
