"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
Object.defineProperty(exports, "parseOneEvent", { enumerable: true, get: function () { return parseOneEvent; } });
Object.defineProperty(exports, "parseMatrixBody", { enumerable: true, get: function () { return parseMatrixBody; } });
const index_js_1 = require("../../core/cjs/index.js");
const files_js_1 = require("./files.js");
const ids_js_1 = require("./ids.js");
const syncBody_js_1 = require("./syncBody.js");
const text_js_1 = require("./text.js");
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const LABEL_MAX = 64;
function envelopeOf(site, context, at) {
    return { t: context.t, channel: site.channel, surface: site.profile, trust: 'untrusted', sender: { ref: context.refOf(at.sender), assurance: 'none' }, updateRef: at.updateRef };
}
/** The relation of a message: what it replaces, the message it answers (not a thread's fallback), its thread root. */
function relationOf(content) {
    const relates = isRecord(content['m.relates_to']) ? content['m.relates_to'] : {};
    const inReply = isRecord(relates['m.in_reply_to']) ? relates['m.in_reply_to'].event_id : undefined;
    const fallback = relates.rel_type === 'm.thread' && relates.is_falling_back === true;
    return {
        ...(relates.rel_type === 'm.replace' && (0, ids_js_1.isEventId)(relates.event_id) ? { replaces: relates.event_id } : {}),
        ...((0, ids_js_1.isEventId)(inReply) && !fallback ? { replyTo: inReply } : {}),
        ...(relates.rel_type === 'm.thread' && (0, ids_js_1.isEventId)(relates.event_id) ? { thread: relates.event_id } : {}),
    };
}
function metaOf(at, replyTo, context) {
    return {
        messageRef: context.refOf((0, ids_js_1.eventRawId)(at.roomId, at.eventId)),
        ...(replyTo === undefined ? {} : { replyToRef: context.refOf((0, ids_js_1.eventRawId)(at.roomId, replyTo)) }),
        ...(at.sender.length <= LABEL_MAX ? { senderLabel: at.sender } : {}),
    };
}
function editUpdate(at, content, original, site, context) {
    const next = content['m.new_content'];
    if (!isRecord(next) || next.msgtype !== 'm.text' || typeof next.body !== 'string')
        return { type: 'ignored', code: 'UNSUPPORTED_CONTENT', updateRef: at.updateRef };
    const text = (0, text_js_1.boundText)(next.body);
    if (text === '')
        return { type: 'ignored', code: 'EMPTY', updateRef: at.updateRef };
    const ts = at.event.origin_server_ts;
    const envelope = envelopeOf(site, context, at);
    const target = { messageId: context.refOf((0, ids_js_1.eventRawId)(at.roomId, original)), author: envelope.sender.ref, at: typeof ts === 'number' && Number.isSafeInteger(ts) && ts > 0 ? ts : context.t };
    return { type: 'inbound', inbound: { ...envelope, input: { type: 'edit', target, text } }, reply: { address: at.roomId }, messageRef: context.refOf((0, ids_js_1.eventRawId)(at.roomId, at.eventId)) };
}
const AUDIO = /^audio\/[a-z0-9.+-]{1,64}/i;
/** A file name kept (code points). */
const NAME_MAX = 128;
/** The keys by which a client says « recorded as a voice message » (MSC3245, unstable then stable). */
const VOICE_KEYS = ['org.matrix.msc3245.voice', 'm.voice'];
/** The mime, name, size and caption of an `m.audio` content; null when it declares a type that is not audio. */
function audioFacts(content, body) {
    const info = isRecord(content.info) ? content.info : {};
    const mime = info.mimetype === undefined ? 'audio/ogg' : typeof info.mimetype === 'string' ? AUDIO.exec(info.mimetype)?.[0].toLowerCase() : undefined;
    if (mime === undefined)
        return null;
    const { size } = info;
    const filename = typeof content.filename === 'string' && content.filename !== '' ? content.filename : null;
    // Spec « Media captions »: `body` is a caption only when a `filename` is given and differs from it.
    const caption = filename === null || filename === content.body ? '' : (0, text_js_1.boundText)(body);
    const name = (0, text_js_1.boundText)(filename ?? body, NAME_MAX).replace(/\s+/g, ' ');
    return { mime, name: name === '' ? 'audio' : name, size: typeof size === 'number' && Number.isSafeInteger(size) && size >= 0 && size < 1e15 ? size : 0, caption };
}
/**
 * A voice message or an audio file of an unencrypted room (`url`, never an encrypted `file`). One not marked as a voice message may be of any day
 * and of anyone: it is marked `forwarded`, as a forwarded message is (Matrix says nothing of forwarding itself).
 */
function audioUpdate(at, content, site, context) {
    const relation = relationOf(content);
    const media = content.file === undefined ? (0, files_js_1.mediaOf)(content.url) : null;
    const body = typeof content.body === 'string' ? content.body : '';
    const facts = audioFacts(content, relation.replyTo === undefined ? body : (0, text_js_1.stripReplyFallback)(body));
    if (relation.replaces !== undefined || media === null || facts === null)
        return { type: 'ignored', code: 'UNSUPPORTED_CONTENT', updateRef: at.updateRef };
    const { caption, ...file } = facts;
    const input = { type: 'attachment', ref: (0, files_js_1.attachmentRefOf)(file.size, media), ...file, ...(caption === '' ? {} : { caption }) };
    const reply = relation.thread === undefined ? { address: at.roomId } : { address: at.roomId, thread: relation.thread };
    const forwarded = VOICE_KEYS.some((key) => isRecord(content[key])) ? {} : { forwarded: true };
    return { type: 'inbound', inbound: { ...envelopeOf(site, context, at), input }, reply, ...metaOf(at, relation.replyTo, context), ...forwarded };
}
function messageUpdate(at, content, site, context) {
    if (content.msgtype === 'm.notice')
        return { type: 'ignored', code: 'NOTICE', updateRef: at.updateRef };
    if (content.msgtype === 'm.audio')
        return audioUpdate(at, content, site, context);
    if (content.msgtype !== 'm.text' || typeof content.body !== 'string')
        return { type: 'ignored', code: 'UNSUPPORTED_CONTENT', updateRef: at.updateRef };
    const relation = relationOf(content);
    if (relation.replaces !== undefined)
        return editUpdate(at, content, relation.replaces, site, context);
    const text = (0, text_js_1.boundText)(relation.replyTo === undefined ? content.body : (0, text_js_1.stripReplyFallback)(content.body));
    if (text === '')
        return { type: 'ignored', code: 'EMPTY', updateRef: at.updateRef };
    const command = (0, text_js_1.commandOf)(text);
    const input = command === null ? { type: 'text', text } : { type: 'command', name: command.name, args: command.args };
    const reply = relation.thread === undefined ? { address: at.roomId } : { address: at.roomId, thread: relation.thread };
    return { type: 'inbound', inbound: { ...envelopeOf(site, context, at), input }, reply, ...metaOf(at, relation.replyTo, context) };
}
/** The room, event and sender of a batch entry, or the code of what is wrong (no `updateRef` when the event has no valid id). */
function locate(entry, site) {
    if (!isRecord(entry) || !(0, ids_js_1.isRoomId)(entry.roomId) || !isRecord(entry.event) || !(0, ids_js_1.isEventId)(entry.event.event_id))
        return { type: 'ignored', code: 'MALFORMED_EVENT' };
    const { event } = entry;
    const eventId = event.event_id;
    const updateRef = (0, index_js_1.namespacedUpdateRef)(site.channel, site.instance, eventId);
    if (!(0, ids_js_1.isUserId)(event.sender))
        return { type: 'ignored', code: 'NO_SENDER', updateRef };
    return { roomId: entry.roomId, event, eventId, sender: event.sender, updateRef };
}
/** The person's server is an allowed one (no list: any). */
const isAllowedPeer = (peer, site) => site.allowedServers === undefined || site.allowedServers.has((0, ids_js_1.serverOf)(peer));
/**
 * What the person of the direct room read (the entry the syncer made of an `m.receipt`): the bot's messages up to those, in that room. The same doors as
 * a message; the raw ids are the ones a reply's `replyToRef` hashes, so an event the hub never sent is simply unknown to the host.
 */
function receiptUpdate(entry, event, site, context) {
    const { roomId } = entry;
    const read = Array.isArray(event.read) ? event.read.filter(ids_js_1.isEventId) : [];
    if (!(0, ids_js_1.isRoomId)(roomId) || !(0, ids_js_1.isUserId)(event.sender) || read.length === 0)
        return { type: 'ignored', code: 'MALFORMED_EVENT' };
    const room = isRecord(entry.room) ? entry.room : {};
    if (event.sender === site.self || room.direct !== true || room.peer !== event.sender || !isAllowedPeer(event.sender, site))
        return { type: 'ignored', code: 'NOT_DIRECT' };
    if (room.encrypted !== false)
        return { type: 'ignored', code: 'ENCRYPTED_ROOM' };
    const updateRef = (0, index_js_1.namespacedUpdateRef)(site.channel, site.instance, context.refOf(`rcp:${roomId}:${event.sender}:${read.join(',')}`));
    const { sender } = event;
    return { type: 'receipt', envelope: envelopeOf(site, context, { sender, updateRef }), messageRefs: read.map((eventId) => context.refOf((0, ids_js_1.eventRawId)(roomId, eventId))) };
}
/** One batch entry: the room must be direct, the sender its other member, the room unencrypted, the event an `m.text` message. */
function parseOneEvent(entry, site, context) {
    if (isRecord(entry) && isRecord(entry.event) && entry.event.type === syncBody_js_1.RECEIPT_TYPE)
        return receiptUpdate(entry, entry.event, site, context);
    const at = locate(entry, site);
    if ('type' in at)
        return at;
    const room = isRecord(entry.room) ? entry.room : {};
    const ignored = (code) => ({ type: 'ignored', code, updateRef: at.updateRef });
    if (at.sender === site.self)
        return ignored('OWN_EVENT');
    if (room.direct !== true || room.peer !== at.sender || !isAllowedPeer(at.sender, site))
        return ignored('NOT_DIRECT');
    if (room.encrypted !== false || at.event.type === 'm.room.encrypted')
        return ignored('ENCRYPTED_ROOM');
    if (at.event.type !== 'm.room.message' || !isRecord(at.event.content))
        return ignored('UNSUPPORTED_EVENT');
    return messageUpdate(at, at.event.content, site, context);
}
/**
 * A verified body: the batch `poll()` built. Any other shape is one `ignored` (never a throw). `verifyWebhook` refuses every
 * call (polling only), so a webhook-branded body never reaches here in production.
 */
function parseMatrixBody(body, site, context) {
    if (!isRecord(body) || body.kind !== syncBody_js_1.BATCH_KIND || !Array.isArray(body.events))
        return [{ type: 'ignored', code: 'MALFORMED_BODY' }];
    return body.events.map((entry) => parseOneEvent(entry, site, context));
}
