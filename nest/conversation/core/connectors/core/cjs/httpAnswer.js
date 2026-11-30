"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_ANSWER_BODY = void 0;
Object.defineProperty(exports, "isHttpAnswer", { enumerable: true, get: function () { return isHttpAnswer; } });
Object.defineProperty(exports, "httpAnswerOf", { enumerable: true, get: function () { return httpAnswerOf; } });
/** Largest answer body accepted, UTF-16 units: an interaction response is a few hundred bytes. */
exports.MAX_ANSWER_BODY = 64 * 1024;
/** The media types an answer may carry: JSON (an interaction response) and plain text (a challenge), with at most a UTF-8 charset (RB3 L2). */
const MEDIA_TYPE = /^(?:application\/json|text\/plain)(?:; ?charset=utf-8)?$/;
/** True for a well-formed answer: an integer status 200-599, a string body within the bound, a media type from the allowlist (`application/json`, `text/plain`, optionally `; charset=utf-8`). */
function isHttpAnswer(value) {
    if (typeof value !== 'object' || value === null || Array.isArray(value))
        return false;
    const { status, body, contentType, ...rest } = value;
    if (Object.keys(rest).length > 0)
        return false;
    if (!Number.isInteger(status) || status < 200 || status > 599)
        return false;
    if (body !== undefined && (typeof body !== 'string' || body.length > exports.MAX_ANSWER_BODY))
        return false;
    return contentType === undefined || (typeof contentType === 'string' && MEDIA_TYPE.test(contentType));
}
/**
 * The answer the host gives the webhook call that produced `updates`: the `answer` of the FIRST update that has one, else a
 * `handshake`'s `response` as a `200` of its own content type, else undefined (the host answers its default, `200` empty). One
 * answer per call: a connector whose call yields several updates puts it on the one that decides.
 */
function httpAnswerOf(updates) {
    for (const update of updates) {
        if (update.answer !== undefined)
            return update.answer;
        if (update.type === 'handshake')
            return { status: 200, body: update.response, contentType: update.contentType };
    }
    return undefined;
}
