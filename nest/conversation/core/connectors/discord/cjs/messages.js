"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GATEWAY_BATCH = void 0;
Object.defineProperty(exports, "isGatewayBatch", { enumerable: true, get: function () { return isGatewayBatch; } });
Object.defineProperty(exports, "parseGatewayBatch", { enumerable: true, get: function () { return parseGatewayBatch; } });
const index_js_1 = require("../../core/cjs/index.js");
const ids_js_1 = require("./ids.js");
const md_js_1 = require("./md.js");
const updates_js_1 = require("./updates.js");
/** The kind that marks a batch the connector's own `poll()` built. */
exports.GATEWAY_BATCH = 'discord.gateway/1';
const DM_CHANNEL = 1;
const TYPE_DEFAULT = 0;
const TYPE_REPLY = 19;
const REFERENCE_FORWARD = 1;
/** The flag of a voice message, recorded in the client when it was sent (`flags`, 1 << 13). */
const FLAG_VOICE_MESSAGE = 8_192;
const COMMAND = /^\/([A-Za-z0-9_-]{1,32})(?:\s+([\s\S]*))?$/;
const MIME = /^[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]{0,60}\/[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]{0,60}/;
const NAME_MAX = 100;
/** Why a message is not a person writing to the bot, or null when it is one. */
function refusalOf(message, author) {
    if (!(0, ids_js_1.isSnowflake)(message.id) || !(0, ids_js_1.isSnowflake)(message.channel_id))
        return 'MALFORMED_MESSAGE';
    if (message.guild_id !== undefined || message.member !== undefined)
        return 'NOT_DIRECT';
    if (message.channel_type !== undefined && message.channel_type !== DM_CHANNEL)
        return 'NOT_DIRECT';
    if (message.webhook_id !== undefined)
        return 'BOT_SENDER';
    if (author === null || !(0, ids_js_1.isSnowflake)(author.id))
        return 'NO_SENDER';
    if (author.bot === true || author.system === true)
        return 'BOT_SENDER';
    if (message.type !== undefined && message.type !== TYPE_DEFAULT && message.type !== TYPE_REPLY)
        return 'UNSUPPORTED_MESSAGE';
    return (0, updates_js_1.isRecord)(message.message_reference) && message.message_reference.type === REFERENCE_FORWARD ? 'FORWARDED' : null;
}
/** The media type Discord gives (`audio/ogg`, sometimes with parameters, which are dropped). */
function mimeOf(raw) {
    return (typeof raw === 'string' ? MIME.exec(raw)?.[0].toLowerCase() : undefined) ?? 'application/octet-stream';
}
/** The first file of a message, as the attachment the core knows; null without one that can be named. */
function fileOf(message) {
    const [file] = Array.isArray(message.attachments) ? message.attachments : [];
    if (!(0, updates_js_1.isRecord)(file) || !(0, ids_js_1.isSnowflake)(file.id))
        return null;
    const { size, filename } = file;
    const name = typeof filename === 'string' ? (0, md_js_1.boundCodePoints)((0, md_js_1.cleanInbound)(filename), NAME_MAX) : '';
    return {
        type: 'attachment', ref: (0, ids_js_1.attachmentRefOf)(String(message.channel_id), String(message.id), file.id), mime: mimeOf(file.content_type),
        name: name === '' ? 'file' : name, size: typeof size === 'number' && Number.isSafeInteger(size) && size >= 0 ? size : 0,
    };
}
/** What the person sent: her words first (a file beside them is not read), else the file alone; null when there is neither. */
function inputOf(message) {
    const text = typeof message.content === 'string' ? (0, md_js_1.boundCodePoints)((0, md_js_1.cleanInbound)(message.content), updates_js_1.INBOUND_MAX_CHARS).trim() : '';
    if (text === '')
        return fileOf(message);
    const command = COMMAND.exec(text);
    if (command === null)
        return { type: 'text', text };
    const args = (command[2] ?? '').split(/\s+/).filter((arg) => arg !== '').slice(0, updates_js_1.MAX_ARGS);
    return { type: 'command', name: (command[1] ?? '').toLowerCase(), args };
}
/**
 * An audio FILE, not a voice message recorded there and then: the voice in it may be of any day and of anyone (a voice note downloaded and sent again), as in a
 * forwarded message. Without the flags nothing says it was recorded: a file.
 */
function isAudioFile(message, input) {
    const { flags } = message;
    return input.type === 'attachment' && input.mime.startsWith('audio/') && !(typeof flags === 'number' && Number.isSafeInteger(flags) && (flags & FLAG_VOICE_MESSAGE) !== 0);
}
/** The facts of the channel: the message itself, the one it answers in the SAME conversation, when it was sent. */
function metaOf(message, context) {
    const channel = String(message.channel_id);
    const { message_reference: reference } = message;
    const replied = (0, updates_js_1.isRecord)(reference) && (0, ids_js_1.isSnowflake)(reference.message_id) && (reference.channel_id === undefined || reference.channel_id === channel) ? reference.message_id : null;
    const sentAt = (0, ids_js_1.snowflakeMs)(message.id);
    return {
        messageRef: context.refOf((0, ids_js_1.messageRawId)(channel, String(message.id))),
        ...(replied === null ? {} : { replyToRef: context.refOf((0, ids_js_1.messageRawId)(channel, replied)) }),
        ...(sentAt === null ? {} : { sentAt }),
    };
}
function messageUpdate(message, site, context) {
    const author = (0, updates_js_1.isRecord)(message.author) ? message.author : null;
    const updateRef = (0, ids_js_1.isSnowflake)(message.id) ? (0, index_js_1.namespacedUpdateRef)(site.channel, site.instance, `m:${message.id}`) : undefined;
    const refusal = refusalOf(message, author);
    if (refusal !== null || author === null || updateRef === undefined)
        return (0, updates_js_1.ignored)(refusal ?? 'MALFORMED_MESSAGE', updateRef);
    const input = inputOf(message);
    if (input === null)
        return (0, updates_js_1.ignored)('EMPTY', updateRef);
    const user = String(author.id);
    const inbound = { ...(0, updates_js_1.envelopeOf)(site, context, updateRef, user), input };
    return { type: 'inbound', inbound, reply: { address: (0, ids_js_1.userAddress)(user) }, ...metaOf(message, context), ...(isAudioFile(message, input) ? { forwarded: true } : {}), ...(0, updates_js_1.labelOf)(author) };
}
/** True for a batch of the connector's own poll (its `via` is judged by the caller: a webhook body of this shape is never one). */
function isGatewayBatch(body) {
    return (0, updates_js_1.isRecord)(body) && body.kind === exports.GATEWAY_BATCH && Array.isArray(body.events);
}
/** Every event of a batch, in order. */
function parseGatewayBatch(batch, site, context) {
    return batch.events.flatMap((event) => (event.t === 'MESSAGE_CREATE' ? [messageUpdate(event.d, site, context)] : event.t === 'INTERACTION_CREATE' ? (0, updates_js_1.parseDiscordBody)(event.d, site, context) : [(0, updates_js_1.ignored)('UNSUPPORTED_EVENT')]));
}
