"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEFAULT_MAX_REQUEST_BYTES = exports.MAX_TEXT_CHARS_LIMIT = exports.DEFAULT_MAX_TEXT_CHARS = exports.MESSAGE_SCHEMA = void 0;
Object.defineProperty(exports, "cleanText", { enumerable: true, get: function () { return cleanText; } });
Object.defineProperty(exports, "readAgentMessage", { enumerable: true, get: function () { return readAgentMessage; } });
Object.defineProperty(exports, "buildAgentMessage", { enumerable: true, get: function () { return buildAgentMessage; } });
const ids_js_1 = require("./ids.js");
const peers_js_1 = require("./peers.js");
exports.MESSAGE_SCHEMA = 'vcc.agent.message/1';
/** Characters of text accepted by default (a longer message is refused, never cut). */
exports.DEFAULT_MAX_TEXT_CHARS = 4000;
exports.MAX_TEXT_CHARS_LIMIT = 16_000;
/** Largest request body accepted or sent by default, bytes. */
exports.DEFAULT_MAX_REQUEST_BYTES = 64 * 1024;
const TOP_FIELDS = ['schema', 'peer', 'messageId', 'agent', 'conversation', 'inReplyTo', 'text', 'attachments'];
const AGENT_FIELDS = ['id', 'label'];
const ATTACHMENT_FIELDS = ['name', 'mime', 'size'];
const CONVERSATION_SHAPE = /^[A-Za-z0-9_.:-]{1,128}$/;
const LABEL_MAX = 160;
const ATTACHMENTS_MAX = 20;
// Controls (tab and newline kept), DEL, C1, line and paragraph separators, bidi controls, the BOM: one reading for everybody.
// eslint-disable-next-line no-control-regex
const TEXT_DROPPED = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u061C\u200E\u200F\u2028\u2029\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const isFields = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const onlyNames = (value, allowed) => Object.keys(value).every((name) => allowed.includes(name));
const shaped = (value, shape) => typeof value === 'string' && shape.test(value);
function validAttachments(value) {
    if (!Array.isArray(value) || value.length > ATTACHMENTS_MAX)
        return false;
    return value.every((entry) => isFields(entry) && onlyNames(entry, ATTACHMENT_FIELDS)
        && typeof entry.name === 'string' && entry.name.length <= 255 && typeof entry.mime === 'string' && entry.mime.length <= 127
        && Number.isSafeInteger(entry.size) && entry.size >= 0);
}
/** The text a peer wrote, made one plain reading: `\r` gone, controls and bidi overrides gone, outer blanks trimmed. */
function cleanText(raw) {
    return raw.replace(/\r\n?/g, '\n').replace(TEXT_DROPPED, '').trim();
}
function readAgent(value) {
    if (!isFields(value) || !onlyNames(value, AGENT_FIELDS) || !shaped(value.id, ids_js_1.AGENT_ID_SHAPE))
        return undefined;
    if (value.label === undefined)
        return { id: value.id };
    return typeof value.label === 'string' && value.label.length <= LABEL_MAX ? { id: value.id, label: value.label } : undefined;
}
/** `ok: false` carries a fixed code (`UNKNOWN_FIELD`, `SCHEMA_UNSUPPORTED`, `ENVELOPE_INVALID`, `TEXT_EMPTY`, `TEXT_TOO_LARGE`). */
function readAgentMessage(body, maxTextChars) {
    if (!isFields(body))
        return { ok: false, code: 'ENVELOPE_INVALID' };
    if (!onlyNames(body, TOP_FIELDS))
        return { ok: false, code: 'UNKNOWN_FIELD' };
    if (body.schema !== exports.MESSAGE_SCHEMA)
        return { ok: false, code: 'SCHEMA_UNSUPPORTED' };
    const agent = readAgent(body.agent);
    const optional = (value, shape) => value === undefined || shaped(value, shape);
    const valid = shaped(body.peer, peers_js_1.PEER_ID_SHAPE) && shaped(body.messageId, ids_js_1.MESSAGE_ID_SHAPE) && agent !== undefined
        && optional(body.conversation, CONVERSATION_SHAPE) && optional(body.inReplyTo, ids_js_1.MESSAGE_ID_SHAPE)
        && (body.attachments === undefined || validAttachments(body.attachments)) && typeof body.text === 'string';
    if (!valid || agent === undefined)
        return { ok: false, code: 'ENVELOPE_INVALID' };
    const text = body.text;
    if (text.length > maxTextChars)
        return { ok: false, code: 'TEXT_TOO_LARGE' };
    const clean = cleanText(text);
    if (clean === '')
        return { ok: false, code: 'TEXT_EMPTY' };
    return { ok: true, message: {
            peer: body.peer, messageId: body.messageId, agentId: agent.id, ...(agent.label === undefined ? {} : { agentLabel: agent.label }),
            ...(body.inReplyTo === undefined ? {} : { inReplyTo: body.inReplyTo }), text: clean,
        } };
}
/**
 * The message of one delivery: the plan's text chunks, the peer's message this answers (`ChannelTarget.thread`), attachment
 * metadata, under `messageId` (the keyed wire id, never the delivery key). Buttons, fallback replies, blocks, signed payloads,
 * attachment refs, the conversation id and the target address are not part of it, by construction (they are not read).
 */
function buildAgentMessage(request, instance, agent, messageId) {
    const { plan, target } = request;
    return {
        schema: exports.MESSAGE_SCHEMA,
        peer: instance,
        messageId,
        agent: agent.label === undefined ? { id: agent.id } : { id: agent.id, label: agent.label },
        ...(target.thread === undefined ? {} : { inReplyTo: target.thread }),
        text: plan.chunks.join('\n\n'),
        ...(plan.attachments.length === 0 ? {} : { attachments: plan.attachments.map(({ name, mime, size }) => ({ name, mime, size })) }),
    };
}
