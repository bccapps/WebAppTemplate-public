"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.FUTURE_SKEW_MS = exports.MAX_UPDATES = exports.INBOUND_MAX_CHARS = void 0;
Object.defineProperty(exports, "boundText", { enumerable: true, get: function () { return boundText; } });
Object.defineProperty(exports, "statusCode", { enumerable: true, get: function () { return statusCode; } });
Object.defineProperty(exports, "parseWhatsAppBody", { enumerable: true, get: function () { return parseWhatsAppBody; } });
const index_js_1 = require("../../core/cjs/index.js");
const format_js_1 = require("./format.js");
const failures_js_1 = require("./failures.js");
const ids_js_1 = require("./ids.js");
/** Text kept from one message (WhatsApp allows 4096; the core's inbound text is bounded to 4000 code points like Telegram's). */
exports.INBOUND_MAX_CHARS = 4000;
/** Updates read from one POST (Meta batches up to 1000). */
exports.MAX_UPDATES = 1000;
/** A message dated later than this after the receive time is refused (clock skew allowance). */
exports.FUTURE_SKEW_MS = 300_000;
const REPLY_ID = /^[\x21-\x7e]{1,256}$/;
const MEDIA_TYPES = new Set(['image', 'video', 'document', 'sticker']);
/** An audio media type, its parameters (`; codecs=opus`) left aside. */
const AUDIO_MIME = /^audio\/[a-z0-9][a-z0-9!#$&^_.+-]{0,60}(?=$|\s*;)/i;
const EXTENSIONS = { 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/amr': 'amr' };
const STATUS_CODES = { sent: 'STATUS_SENT', delivered: 'STATUS_DELIVERED', read: 'STATUS_READ' };
function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
const ignored = (code, updateRef) => (updateRef === undefined ? { type: 'ignored', code } : { type: 'ignored', code, updateRef });
/** The text of a message: controls dropped, trimmed, bounded (`…` last); empty when nothing is left. */
function boundText(text) {
    return (0, format_js_1.boundCodePoints)((0, format_js_1.dropControls)(text).replace(/\r\n?/g, '\n').trim(), exports.INBOUND_MAX_CHARS);
}
function envelopeOf(site, context, updateRef, from) {
    return {
        t: context.t, channel: site.channel, surface: site.profile, trust: 'untrusted',
        sender: { ref: context.refOf((0, ids_js_1.userRawId)(site.instance, from)), assurance: 'none' }, updateRef,
    };
}
/** The profile name of the contact whose `wa_id` is the sender's: a label for a linking UI (cleaned and bounded by the framework), never the number. */
function labelOf(value, from) {
    const contact = (Array.isArray(value.contacts) ? value.contacts : []).find((entry) => isRecord(entry) && entry.wa_id === from);
    const name = isRecord(contact) && isRecord(contact.profile) ? contact.profile.name : undefined;
    return typeof name === 'string' && name.trim() !== '' ? { senderLabel: name } : {};
}
/** The id of the message a message quotes or a button belongs to (`context.id`), when it has the shape of a `wamid`. */
function contextId(message) {
    const id = isRecord(message.context) ? message.context.id : undefined;
    return (0, ids_js_1.isWamid)(id) ? id : undefined;
}
/** The channel facts beside a message: its own ref, the quoted one, the contact's label, when it was sent, and whether WhatsApp says it was forwarded. */
function metaOf(message, value, from, id, context) {
    const quoted = contextId(message);
    const flags = isRecord(message.context) ? message.context : {};
    return {
        messageRef: context.refOf((0, ids_js_1.messageRawId)(id)), ...(quoted === undefined ? {} : { replyToRef: context.refOf((0, ids_js_1.messageRawId)(quoted)) }), ...labelOf(value, from),
        sentAt: Number(message.timestamp) * 1000, ...(flags.forwarded === true || flags.frequently_forwarded === true ? { forwarded: true } : {}),
    };
}
function textInput(message) {
    const body = isRecord(message.text) ? message.text.body : undefined;
    if (typeof body !== 'string')
        return 'UNSUPPORTED_CONTENT';
    const text = boundText(body);
    return text === '' ? 'EMPTY' : { type: 'text', text };
}
/** A voice message or an audio file, named by its media id (never by its address, which expires). WhatsApp declares no size. */
function audioInput(message) {
    const audio = isRecord(message.audio) ? message.audio : {};
    const mime = typeof audio.mime_type === 'string' ? AUDIO_MIME.exec(audio.mime_type)?.[0].toLowerCase() : undefined;
    if (!(0, ids_js_1.isMediaId)(audio.id) || mime === undefined)
        return 'MEDIA_UNSUPPORTED';
    const name = `${audio.voice === true ? 'voice' : 'audio'}.${EXTENSIONS[mime] ?? 'bin'}`;
    return { type: 'attachment', ref: audio.id, mime, name, size: 0 };
}
/** An audio FILE (not recorded there and then, `voice` not `true`) may be of any day and of anyone: `forwarded`, as for a forwarded one. */
function isAudioFile(message) {
    return message.type === 'audio' && !(isRecord(message.audio) && message.audio.voice === true);
}
function inputUpdate(read, message, value, from, id, site, context) {
    const updateRef = (0, index_js_1.namespacedUpdateRef)(site.channel, site.instance, context.refOf((0, ids_js_1.updateRawId)(id)));
    const input = read(message);
    if (typeof input === 'string')
        return ignored(input, updateRef);
    const inbound = { ...envelopeOf(site, context, updateRef, from), input };
    return { type: 'inbound', inbound, reply: { address: from }, ...metaOf(message, value, from, id, context), ...(isAudioFile(message) ? { forwarded: true } : {}) };
}
/** A pressed reply button (or list row) of one of our messages: the signed id stays in `data`; the origin names the number, the person and the message. */
function pressUpdate(message, from, id, site, context) {
    const updateRef = (0, index_js_1.namespacedUpdateRef)(site.channel, site.instance, context.refOf((0, ids_js_1.updateRawId)(id)));
    const { interactive } = message;
    const reply = isRecord(interactive) ? (interactive.type === 'button_reply' ? interactive.button_reply : interactive.type === 'list_reply' ? interactive.list_reply : undefined) : undefined;
    if (!isRecord(reply))
        return ignored('UNSUPPORTED_INTERACTIVE', updateRef);
    const data = reply.id;
    const card = contextId(message);
    if (typeof data !== 'string' || !REPLY_ID.test(data))
        return ignored('NO_DATA', updateRef);
    if (card === undefined)
        return ignored('MALFORMED_PRESS', updateRef);
    const origin = { phoneNumberId: site.instance, user: from, message: card, sentRef: card };
    return { type: 'press', envelope: envelopeOf(site, context, updateRef, from), data, origin, reply: { address: from } };
}
/** Why a message cannot be used at all (a code), or null: shape, group chat, age. */
function unusable(message, site, context) {
    if (!(0, ids_js_1.isWamid)(message.id))
        return 'MALFORMED_UPDATE';
    if (message.group_id !== undefined)
        return 'NOT_DIRECT';
    if (!(0, ids_js_1.isWaId)(message.from))
        return 'NO_SENDER';
    const seconds = typeof message.timestamp === 'string' && /^\d{1,12}$/.test(message.timestamp) ? Number(message.timestamp) : null;
    if (seconds === null)
        return 'MALFORMED_UPDATE';
    if (context.t - seconds * 1000 > site.maxAgeMs)
        return 'STALE_MESSAGE';
    return seconds * 1000 - context.t > exports.FUTURE_SKEW_MS ? 'FUTURE_MESSAGE' : null;
}
function typedUpdate(message, value, from, id, site, context) {
    switch (message.type) {
        case 'text': return inputUpdate(textInput, message, value, from, id, site, context);
        case 'audio': return inputUpdate(audioInput, message, value, from, id, site, context);
        case 'interactive': return pressUpdate(message, from, id, site, context);
        default: return ignored(typeof message.type === 'string' && MEDIA_TYPES.has(message.type) ? 'MEDIA_UNSUPPORTED' : 'UNSUPPORTED_TYPE');
    }
}
/** One entry of `messages[]`: refused or ignored under a fixed code, else a text or a press. */
function messageUpdate(message, value, site, context) {
    if (!isRecord(message))
        return ignored('MALFORMED_UPDATE');
    const problem = unusable(message, site, context);
    if (problem !== null)
        return ignored(problem);
    const { id, from } = message;
    return typedUpdate(message, value, from, id, site, context);
}
/** The integer `code` of the first entry of a failed status's `errors[]`, or undefined (never its title, message or details). */
function failedStatusCode(status) {
    const first = Array.isArray(status.errors) ? status.errors[0] : undefined;
    const code = isRecord(first) ? first.code : undefined;
    return typeof code === 'number' && Number.isInteger(code) ? code : undefined;
}
/** The fixed ignored code of one `statuses[]` entry: its kind, a failed one by the class of its error code (`statusFailureCode`). */
function statusCode(status) {
    if (!isRecord(status) || typeof status.status !== 'string')
        return 'UNSUPPORTED_STATUS';
    if (status.status === 'failed')
        return (0, failures_js_1.statusFailureCode)(failedStatusCode(status));
    return STATUS_CODES[status.status] ?? 'UNSUPPORTED_STATUS';
}
/** One message of ours a person read (`status: read`, only when they share their read receipts): who, and which message; null for a group or a malformed entry. */
function readUpdate(status, site, context) {
    const { id, recipient_id: reader, recipient_type: kind } = status;
    if (!(0, ids_js_1.isWamid)(id) || !(0, ids_js_1.isWaId)(reader) || (kind !== undefined && kind !== 'individual'))
        return null;
    const updateRef = (0, index_js_1.namespacedUpdateRef)(site.channel, site.instance, context.refOf(`rcp:${id}`));
    return { type: 'receipt', envelope: envelopeOf(site, context, updateRef, reader), messageRefs: [context.refOf((0, ids_js_1.messageRawId)(id))] };
}
/** One entry of `statuses[]`: a `read` one is a receipt; the others (sent / delivered / failed) are ignored under the code of their kind. */
function statusUpdate(status, site, context) {
    const read = isRecord(status) && status.status === 'read' ? readUpdate(status, site, context) : null;
    return read ?? ignored(statusCode(status));
}
/** The updates of one `changes[]` entry: of this number only, `messages` and `statuses` read, any other field ignored. */
function changeUpdates(change, site, context) {
    if (!isRecord(change) || !isRecord(change.value))
        return [ignored('MALFORMED_UPDATE')];
    const { value } = change;
    if (change.field !== 'messages' || value.messaging_product !== 'whatsapp')
        return [ignored('UNSUPPORTED_FIELD')];
    const number = isRecord(value.metadata) ? value.metadata.phone_number_id : undefined;
    if (!(0, ids_js_1.isPhoneNumberId)(number))
        return [ignored('MALFORMED_UPDATE')];
    if (number !== site.instance)
        return [ignored('OTHER_NUMBER')];
    const messages = (Array.isArray(value.messages) ? value.messages.slice(0, exports.MAX_UPDATES) : []).map((message) => messageUpdate(message, value, site, context));
    const statuses = (Array.isArray(value.statuses) ? value.statuses.slice(0, exports.MAX_UPDATES) : []).map((status) => statusUpdate(status, site, context));
    return [...messages, ...statuses, ...(value.errors === undefined ? [] : [ignored('ACCOUNT_ERROR')])];
}
/**
 * A verified body: a `whatsapp_business_account` notification. Any other shape is one `ignored` (never a throw); at most
 * `MAX_UPDATES` updates are read (one `ignored('TOO_MANY_UPDATES')` closes a longer list).
 */
function parseWhatsAppBody(body, site, context) {
    if (!isRecord(body))
        return [ignored('MALFORMED_BODY')];
    if (body.object !== 'whatsapp_business_account' || !Array.isArray(body.entry))
        return [ignored('UNSUPPORTED_UPDATE')];
    const out = [];
    for (const entry of body.entry) {
        const changes = isRecord(entry) && Array.isArray(entry.changes) ? entry.changes : [];
        for (const change of changes) {
            if (out.length >= exports.MAX_UPDATES)
                return [...out, ignored('TOO_MANY_UPDATES')];
            out.push(...changeUpdates(change, site, context));
        }
    }
    return out.length === 0 ? [ignored('NO_CHANGES')] : out;
}
