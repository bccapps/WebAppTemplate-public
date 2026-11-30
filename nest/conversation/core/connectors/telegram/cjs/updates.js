"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.INBOUND_MAX_CHARS = void 0;
Object.defineProperty(exports, "isLinkCode", { enumerable: true, get: function () { return isLinkCode; } });
Object.defineProperty(exports, "boundText", { enumerable: true, get: function () { return boundText; } });
Object.defineProperty(exports, "messageRawId", { enumerable: true, get: function () { return messageRawId; } });
Object.defineProperty(exports, "parseOneUpdate", { enumerable: true, get: function () { return parseOneUpdate; } });
Object.defineProperty(exports, "parseTelegramBody", { enumerable: true, get: function () { return parseTelegramBody; } });
const index_js_1 = require("../../core/cjs/index.js");
/** Text kept from one message (Telegram allows 4096): vx-public bounds an inbound text to 4000 code points. */
exports.INBOUND_MAX_CHARS = 4000;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g;
const CALLBACK_ID = /^[\x21-\x7e]{1,128}$/;
const CALLBACK_DATA = /^[\x21-\x7e]{1,64}$/;
const FILE_ID = /^[\w-]{1,200}$/;
const MIME = /^[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]{0,126}\/[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]{0,126}$/;
const BOT_COMMAND = /^\/([A-Za-z0-9_]{1,32})(?:@[A-Za-z0-9_]{1,64})?(?:\s+([\s\S]*))?$/;
const LINK_CODE = /^[A-Za-z0-9_-]{20,64}$/;
const USERNAME = /^[A-Za-z0-9_]{5,32}$/;
function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function idString(value) {
    return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? String(value) : null;
}
/** True for the shape of a `/start` link code (20-64 characters of `[A-Za-z0-9_-]`): the host, not the connector, redeems it. */
function isLinkCode(value) {
    return LINK_CODE.test(value);
}
/** The text of a message, stripped of control characters, trimmed, cut to `max` code points (the last becomes `…`). */
function boundText(text, max = exports.INBOUND_MAX_CHARS) {
    const clean = text.replace(/\r\n?/g, '\n').replace(CONTROL_CHARS, '').trim();
    const points = [...clean];
    return points.length <= max ? clean : `${points.slice(0, max - 1).join('')}…`;
}
/** The sender and chat of a message of a private chat with a person (chat id = the person's own id); otherwise why it is ignored (a fixed code). */
function personOf(message) {
    const { chat, from } = message;
    if (!isRecord(chat) || chat.type !== 'private')
        return 'NOT_PRIVATE';
    if (!isRecord(from))
        return 'NO_SENDER';
    if (from.is_bot === true)
        return 'BOT_SENDER';
    const userId = idString(from.id);
    const chatId = idString(chat.id);
    if (userId === null || chatId === null)
        return 'NO_SENDER';
    // In a private chat the chat id IS the person's own id. A host revokes and addresses by either one (link `address`, card account, sender
    // reference): an update where they differ is not a private chat with that person, whatever `type` says (fail closed).
    return chatId === userId ? { userId, chatId, from } : 'NOT_PRIVATE';
}
function envelopeOf(site, context, updateRef, person) {
    return {
        t: context.t, channel: site.channel, surface: site.profile, trust: 'untrusted',
        sender: { ref: context.refOf(person.userId), assurance: 'none' }, updateRef,
    };
}
function commandOf(text) {
    const match = BOT_COMMAND.exec(text);
    if (match === null)
        return null;
    const rest = match[2] ?? '';
    return { name: (match[1] ?? '').toLowerCase(), args: rest.split(/\s+/).filter((arg) => arg !== '') };
}
function voiceInput(voice, caption) {
    const fileId = voice.file_id;
    if (typeof fileId !== 'string' || !FILE_ID.test(fileId))
        return null;
    const size = voice.file_size;
    const mime = typeof voice.mime_type === 'string' && MIME.test(voice.mime_type) ? voice.mime_type : 'audio/ogg';
    const base = { type: 'attachment', ref: fileId, mime, name: 'voice.ogg', size: typeof size === 'number' && Number.isSafeInteger(size) && size >= 0 ? size : 0 };
    const text = typeof caption === 'string' ? boundText(caption) : '';
    return text === '' ? base : { ...base, caption: text };
}
function inputOf(message) {
    if (isRecord(message.voice))
        return voiceInput(message.voice, message.caption) ?? 'MALFORMED_VOICE';
    if (typeof message.text !== 'string')
        return 'UNSUPPORTED_CONTENT';
    const text = boundText(message.text);
    if (text === '')
        return 'EMPTY';
    const command = commandOf(text);
    return command === null ? { type: 'text', text } : { type: 'command', name: command.name, args: command.args };
}
/**
 * The raw id the host and the connector hash for the channel's own message (`refOf(messageRawId(instance, chat, message))`):
 * an `edit`'s `target.messageId`, the `messageRef` and the `replyToRef` of an inbound update carry that keyed ref, never the
 * triple. The BOT is part of it: Telegram numbers the messages of each private chat on its own, and the same person talks
 * to the operator's bot and to a personal bot in two chats whose `message_id`s collide, so a ref without the bot would point
 * a reply at the other bot's card. A host that kept the `sent` message ids of a delivery (`ExecuteOutcome.sent`: the bare
 * `message_id`) hashes the same raw id from the instance it sent through (`registry` record) and the chat it sent to, so it
 * can resolve a `replyToRef` to the card it answers.
 */
function messageRawId(instance, chatId, messageId) {
    return `msg:${instance}:${chatId}:${messageId}`;
}
/** The fields that say a message was forwarded (`forward_origin`, and the ones it replaced in Bot API 7.0) or posted by an inline bot on the sender's behalf (`via_bot`). */
const FORWARD_FIELDS = ['forward_origin', 'forward_date', 'forward_from', 'forward_from_chat', 'forward_sender_name', 'via_bot'];
/**
 * True when the message is NOT authored by the sender now, which a host's « who spoke » guard must read as `forwarded`: Telegram marks it
 * forwarded (`forward_origin` and its older fields), automatically forwarded from a linked channel (`is_automatic_forward: true`), or
 * posted through an inline bot (`via_bot`: the voice note or text came out of a bot, not out of the sender's own recording).
 */
function isForwarded(message) {
    return message.is_automatic_forward === true || FORWARD_FIELDS.some((field) => message[field] !== undefined && message[field] !== null);
}
/** `message.date` (seconds) as the ms epoch the channel says the message was sent, or null when it says nothing usable. */
function sentAtOf(message) {
    const { date } = message;
    return typeof date === 'number' && Number.isSafeInteger(date) && date > 0 ? date * 1000 : null;
}
/**
 * The channel facts beside a message: its own ref, the ref of the message it answers (both scoped to the bot), the sender's
 * language, an `@handle` label, whether it was forwarded and when it was sent (`message.date`; for a forward, the date of the
 * forwarding, not of the original: `forwarded` is what tells the host the voice is not the sender's now).
 */
function metaOf(message, person, site, context) {
    const own = idString(message.message_id);
    const replied = isRecord(message.reply_to_message) ? idString(message.reply_to_message.message_id) : null;
    const lang = (0, index_js_1.normalizeLang)(person.from.language_code);
    const { username } = person.from;
    const sentAt = sentAtOf(message);
    return {
        ...(own === null ? {} : { messageRef: context.refOf(messageRawId(site.instance, person.chatId, own)) }),
        ...(replied === null ? {} : { replyToRef: context.refOf(messageRawId(site.instance, person.chatId, replied)) }),
        ...(lang === undefined ? {} : { lang }),
        ...(typeof username === 'string' && USERNAME.test(username) ? { senderLabel: `@${username}` } : {}),
        ...(isForwarded(message) ? { forwarded: true } : {}),
        ...(sentAt === null ? {} : { sentAt }),
    };
}
function messageUpdate(message, site, context, updateRef) {
    const person = personOf(message);
    if (typeof person === 'string')
        return { type: 'ignored', code: person, updateRef };
    const input = inputOf(message);
    if (typeof input === 'string')
        return { type: 'ignored', code: input, updateRef };
    const reply = { address: person.chatId };
    return { type: 'inbound', inbound: { ...envelopeOf(site, context, updateRef, person), input }, reply, ...metaOf(message, person, site, context) };
}
function editUpdate(message, site, context, updateRef) {
    const person = personOf(message);
    if (typeof person === 'string')
        return { type: 'ignored', code: person, updateRef };
    const messageId = idString(message.message_id);
    if (typeof message.text !== 'string' || messageId === null)
        return { type: 'ignored', code: 'UNSUPPORTED_CONTENT', updateRef };
    const text = boundText(message.text);
    if (text === '')
        return { type: 'ignored', code: 'EMPTY', updateRef };
    const date = message.date;
    const at = typeof date === 'number' && Number.isSafeInteger(date) && date > 0 ? date * 1000 : context.t;
    const envelope = envelopeOf(site, context, updateRef, person);
    const target = { messageId: context.refOf(messageRawId(site.instance, person.chatId, messageId)), author: envelope.sender.ref, at };
    return { type: 'inbound', inbound: { ...envelope, input: { type: 'edit', target, text } }, reply: { address: person.chatId }, ...metaOf(message, person, site, context) };
}
function pressUpdate(query, site, context, updateRef) {
    if (!isRecord(query) || typeof query.id !== 'string' || !CALLBACK_ID.test(query.id))
        return { type: 'ignored', code: 'MALFORMED_PRESS', updateRef };
    const { message } = query;
    const person = personOf({ chat: isRecord(message) ? message.chat : undefined, from: query.from });
    const messageId = isRecord(message) ? idString(message.message_id) : null;
    if (typeof person === 'string')
        return { type: 'ignored', code: person, updateRef };
    if (messageId === null)
        return { type: 'ignored', code: 'NOT_PRIVATE', updateRef };
    if (typeof query.data !== 'string' || !CALLBACK_DATA.test(query.data))
        return { type: 'ignored', code: 'NO_DATA', updateRef };
    const lang = (0, index_js_1.normalizeLang)(person.from.language_code);
    const origin = {
        chat: person.chatId, from: person.userId, message: messageId, callbackQueryId: query.id,
        ...(lang === undefined ? {} : { lang }),
    };
    return { type: 'press', envelope: envelopeOf(site, context, updateRef, person), data: query.data, origin, reply: { address: person.chatId } };
}
/** One raw update. An update with no usable `update_id` carries no `updateRef` (the host cannot dedupe what it cannot name). */
function parseOneUpdate(update, site, context) {
    const id = isRecord(update) ? update.update_id : undefined;
    if (!isRecord(update) || typeof id !== 'number' || !Number.isSafeInteger(id) || id < 0)
        return { type: 'ignored', code: 'MALFORMED_UPDATE' };
    const updateRef = (0, index_js_1.namespacedUpdateRef)(site.channel, site.instance, id);
    if (update.callback_query !== undefined)
        return pressUpdate(update.callback_query, site, context, updateRef);
    if (isRecord(update.message))
        return messageUpdate(update.message, site, context, updateRef);
    if (isRecord(update.edited_message))
        return editUpdate(update.edited_message, site, context, updateRef);
    return { type: 'ignored', code: 'UNSUPPORTED_UPDATE', updateRef };
}
/**
 * A verified body: one update object from the webhook, the array of a `getUpdates` batch from a poll. Any other shape is
 * one `ignored` (never a throw).
 */
function parseTelegramBody(body, via, site, context) {
    if (via === 'poll' ? !Array.isArray(body) : !isRecord(body))
        return [{ type: 'ignored', code: 'MALFORMED_BODY' }];
    const updates = Array.isArray(body) ? body : [body];
    return updates.map((update) => parseOneUpdate(update, site, context));
}
