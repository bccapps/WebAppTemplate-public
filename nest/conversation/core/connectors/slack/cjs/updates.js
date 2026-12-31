"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.INBOUND_MAX_CHARS = void 0;
Object.defineProperty(exports, "boundText", { enumerable: true, get: function () { return boundText; } });
Object.defineProperty(exports, "parseSlackBody", { enumerable: true, get: function () { return parseSlackBody; } });
const index_js_1 = require("../../core/cjs/index.js");
const ids_js_1 = require("./ids.js");
const mrkdwn_js_1 = require("./mrkdwn.js");
/** Text kept from one message (Slack allows 40 000; the core's inbound text is bounded to 4000 code points like Telegram's). */
exports.INBOUND_MAX_CHARS = 4000;
const EVENT_ID = /^[A-Za-z0-9_-]{1,64}$/;
const TRIGGER_ID = /^[A-Za-z0-9._-]{1,128}$/;
/** Slack's challenge is a random alphanumeric string; anything with other characters is not echoed (the answer is `text/plain` anyway). */
const CHALLENGE = /^[A-Za-z0-9_.~-]{1,512}$/;
const BUTTON_VALUE = /^[\x21-\x7e]{1,2000}$/;
const COMMAND = /^\/([A-Za-z0-9_-]{1,32})$/;
const MIME = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,60}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,60}(?=$|\s*;)/i;
/** The containers a recorded audio clip (`subtype: slack_audio`) may be declared as a video in. */
const CLIP_MIMES = new Map([['video/mp4', 'audio/mp4'], ['video/webm', 'audio/webm']]);
/** Code points kept of a file name. */
const NAME_MAX = 100;
function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
const ignored = (code, updateRef) => (updateRef === undefined ? { type: 'ignored', code } : { type: 'ignored', code, updateRef });
/** Why a payload is not this connector's (another workspace or app), as a code; null when it is. */
function foreign(site, team, appId) {
    if (team !== site.instance)
        return 'OTHER_TEAM';
    return site.appId !== undefined && appId !== site.appId ? 'OTHER_APP' : null;
}
/** The text of a message: decoded, bounded (`…` last); empty when nothing is left. */
function boundText(text) {
    return (0, mrkdwn_js_1.boundCodePoints)((0, mrkdwn_js_1.decodeInbound)(text), exports.INBOUND_MAX_CHARS);
}
function envelopeOf(site, context, updateRef, user) {
    return {
        t: context.t, channel: site.channel, surface: site.profile, trust: 'untrusted',
        sender: { ref: context.refOf((0, ids_js_1.userRawId)(site.instance, user)), assurance: 'none' }, updateRef,
    };
}
function handshakeOf(body) {
    const { challenge } = body;
    return typeof challenge === 'string' && CHALLENGE.test(challenge) ? { type: 'handshake', response: challenge, contentType: 'text/plain' } : ignored('MALFORMED_UPDATE');
}
/** The reply address of a message: its conversation, in its thread when it has one. */
function replyOf(channel, thread) {
    return (0, ids_js_1.isTs)(thread) ? { address: channel, thread } : { address: channel };
}
/** The channel facts beside a message: its own ref and, in a thread, the ref of the thread's first message (what a reply answers). */
function metaOf(channel, ts, thread, context) {
    return {
        messageRef: context.refOf((0, ids_js_1.messageRawId)(channel, ts)),
        ...((0, ids_js_1.isTs)(thread) && thread !== ts ? { replyToRef: context.refOf((0, ids_js_1.messageRawId)(channel, thread)) } : {}),
    };
}
function locatedOf(message, channel) {
    const { user, ts } = message;
    if (!(0, ids_js_1.isUserId)(user))
        return 'NO_SENDER';
    return (0, ids_js_1.isChannelId)(channel) && (0, ids_js_1.isTs)(ts) ? { user, channel, ts } : 'MALFORMED_UPDATE';
}
function textMessage(event, site, context, updateRef) {
    const found = locatedOf(event, event.channel);
    if (typeof found === 'string')
        return ignored(found, updateRef);
    if (typeof event.text !== 'string')
        return ignored('UNSUPPORTED_CONTENT', updateRef);
    const text = boundText(event.text);
    if (text === '')
        return ignored('EMPTY', updateRef);
    const inbound = { ...envelopeOf(site, context, updateRef, found.user), input: { type: 'text', text } };
    return { type: 'inbound', inbound, reply: replyOf(found.channel, event.thread_ts), ...sentMetaOf(found, event.thread_ts, context) };
}
/** The facts of a message a person sent: `metaOf`, and when Slack says it was sent. */
function sentMetaOf(found, thread, context) {
    const sentAt = msOf(found.ts);
    return { ...metaOf(found.channel, found.ts, thread, context), ...(sentAt === null ? {} : { sentAt }) };
}
/** The media type of an audio file, or null: `audio/…`, or a recorded clip in a video container. A file held elsewhere (remote) is not one. */
function audioMimeOf(file) {
    if (file.mode === 'external' || file.is_external === true)
        return null;
    const mime = typeof file.mimetype === 'string' ? MIME.exec(file.mimetype)?.[0].toLowerCase() : undefined;
    if (mime === undefined)
        return null;
    if (mime.startsWith('audio/'))
        return mime;
    return file.subtype === 'slack_audio' ? (CLIP_MIMES.get(mime) ?? null) : null;
}
/** The first audio file of a shared message, with its media type; else the code the message is ignored under. */
function audioOf(files) {
    const list = (Array.isArray(files) ? files : []).filter(isRecord);
    for (const file of list) {
        const mime = audioMimeOf(file);
        if (mime !== null && (0, ids_js_1.isFileId)(file.id))
            return { file: { ...file, id: file.id }, mime };
    }
    // Slack Connect: the event names the file only, its kind is not known without another call.
    return list.some((file) => file.file_access === 'check_file_info') ? 'FILE_INFO_REQUIRED' : 'UNSUPPORTED_SUBTYPE';
}
function attachmentOf(file, mime, words) {
    const name = typeof file.name === 'string' ? (0, mrkdwn_js_1.boundCodePoints)((0, mrkdwn_js_1.decodeInbound)(file.name), NAME_MAX).trim() : '';
    const size = typeof file.size === 'number' && Number.isSafeInteger(file.size) && file.size >= 0 ? file.size : 0;
    const caption = typeof words === 'string' ? boundText(words) : '';
    return { type: 'attachment', ref: file.id, mime, name: name === '' ? 'audio' : name, size, ...(caption === '' ? {} : { caption }) };
}
/**
 * Not a clip recorded there and then by the sender (an uploaded audio file, a file of someone else, one shared again later): its voice may
 * be of any day and of anyone, `forwarded`.
 */
function isNotRecorded(event, file) {
    return file.subtype !== 'slack_audio' || file.user !== event.user || event.upload === false;
}
/** A `file_share`: the audio it holds, under the same refusals as a text; other files are ignored as before. */
function fileMessage(event, site, context, updateRef) {
    const audio = audioOf(event.files);
    if (typeof audio === 'string')
        return ignored(audio, updateRef);
    const found = locatedOf(event, event.channel);
    if (typeof found === 'string')
        return ignored(found, updateRef);
    const inbound = { ...envelopeOf(site, context, updateRef, found.user), input: attachmentOf(audio.file, audio.mime, event.text) };
    const forwarded = isNotRecorded(event, audio.file) ? { forwarded: true } : {};
    return { type: 'inbound', inbound, reply: replyOf(found.channel, event.thread_ts), ...sentMetaOf(found, event.thread_ts, context), ...forwarded };
}
function isBot(message) {
    return isRecord(message) && (typeof message.bot_id === 'string' || message.subtype === 'bot_message');
}
/** The ms of a Slack `ts` (`1700000000.000100`), or null. */
function msOf(ts) {
    return (0, ids_js_1.isTs)(ts) ? Math.floor(Number(ts) * 1000) : null;
}
/** `message_changed` is an edit only when the person changed the text: link unfurls and bot updates raise it too (to be confirmed). */
function editMessage(event, site, context, updateRef) {
    const { message, previous_message: before } = event;
    if (!isRecord(message) || isBot(message))
        return ignored(isRecord(message) ? 'BOT_SENDER' : 'MALFORMED_UPDATE', updateRef);
    const found = locatedOf(message, event.channel);
    if (typeof found === 'string')
        return ignored(found, updateRef);
    const edited = message.edited;
    const text = typeof message.text === 'string' ? boundText(message.text) : '';
    const unchanged = isRecord(before) && typeof before.text === 'string' && boundText(before.text) === text;
    if (!isRecord(edited) || text === '' || unchanged)
        return ignored('NOT_AN_EDIT', updateRef);
    const envelope = envelopeOf(site, context, updateRef, found.user);
    const target = { messageId: context.refOf((0, ids_js_1.messageRawId)(found.channel, found.ts)), author: envelope.sender.ref, at: msOf(edited.ts) ?? msOf(found.ts) ?? context.t };
    return { type: 'inbound', inbound: { ...envelope, input: { type: 'edit', target, text } }, reply: replyOf(found.channel, message.thread_ts), ...metaOf(found.channel, found.ts, message.thread_ts, context) };
}
/** A `message` event: only a direct message with a person, plain or a thread broadcast; its edits; the rest ignored with a fixed code. */
function messageEvent(event, site, context, updateRef) {
    if (event.channel_type !== 'im')
        return ignored('NOT_DIRECT', updateRef);
    if (isBot(event))
        return ignored('BOT_SENDER', updateRef);
    const { subtype } = event;
    if (subtype === undefined || subtype === 'thread_broadcast')
        return textMessage(event, site, context, updateRef);
    if (subtype === 'file_share')
        return fileMessage(event, site, context, updateRef);
    if (subtype === 'message_changed')
        return editMessage(event, site, context, updateRef);
    return ignored(subtype === 'message_deleted' ? 'MESSAGE_DELETED' : 'UNSUPPORTED_SUBTYPE', updateRef);
}
function eventUpdate(body, site, context) {
    const id = body.event_id;
    if (typeof id !== 'string' || !EVENT_ID.test(id) || !isRecord(body.event))
        return ignored('MALFORMED_UPDATE');
    const updateRef = (0, index_js_1.namespacedUpdateRef)(site.channel, site.instance, id);
    const other = foreign(site, body.team_id, body.api_app_id);
    if (other !== null)
        return ignored(other, updateRef);
    return body.event.type === 'message' ? messageEvent(body.event, site, context, updateRef) : ignored('UNSUPPORTED_EVENT', updateRef);
}
function firstButton(payload) {
    const [action] = Array.isArray(payload.actions) ? payload.actions : [];
    return isRecord(action) && action.type === 'button' && typeof action.value === 'string' && BUTTON_VALUE.test(action.value) ? action.value : null;
}
/** A pressed button of a message. The signed `value` stays in `data`; the origin names the workspace, conversation, user and message. */
function pressUpdate(payload, site, context) {
    const trigger = payload.trigger_id;
    if (typeof trigger !== 'string' || !TRIGGER_ID.test(trigger))
        return ignored('MALFORMED_PRESS');
    const updateRef = (0, index_js_1.namespacedUpdateRef)(site.channel, site.instance, `i:${trigger}`);
    const other = foreign(site, isRecord(payload.team) ? payload.team.id : undefined, payload.api_app_id);
    if (other !== null)
        return ignored(other, updateRef);
    const { user, channel, message } = payload;
    const userId = isRecord(user) ? user.id : undefined;
    const channelId = isRecord(channel) ? channel.id : undefined;
    const ts = isRecord(message) ? message.ts : undefined;
    if (!(0, ids_js_1.isUserId)(userId))
        return ignored('NO_SENDER', updateRef);
    if (!(0, ids_js_1.isChannelId)(channelId) || !(0, ids_js_1.isTs)(ts))
        return ignored('MALFORMED_PRESS', updateRef);
    const data = firstButton(payload);
    if (data === null)
        return ignored('NO_DATA', updateRef);
    const origin = { team: site.instance, channel: channelId, user: userId, message: ts, sentRef: (0, ids_js_1.sentRefOf)(channelId, ts) };
    return { type: 'press', envelope: envelopeOf(site, context, updateRef, userId), data, origin, reply: replyOf(channelId, isRecord(message) ? message.thread_ts : undefined) };
}
/**
 * A slash command (`/vx link <code>`): `command { name, args }`. Only a command typed in a direct message is read (`channel_id`
 * `D…`, like a message event: `NOT_DIRECT` otherwise, so a command typed in a public channel is never acted on); the answer goes to
 * the person's own direct message with the bot (`address` = their user id, Slack opens it), never to the channel the command was
 * typed in. Never traced.
 */
function commandUpdate(body, site, context) {
    const trigger = body.trigger_id;
    const match = typeof body.command === 'string' ? COMMAND.exec(body.command) : null;
    if (typeof trigger !== 'string' || !TRIGGER_ID.test(trigger) || match === null)
        return ignored('MALFORMED_COMMAND');
    const updateRef = (0, index_js_1.namespacedUpdateRef)(site.channel, site.instance, `c:${trigger}`);
    const other = foreign(site, body.team_id, body.api_app_id);
    if (other !== null)
        return ignored(other, updateRef);
    if (!(0, ids_js_1.isUserId)(body.user_id))
        return ignored('NO_SENDER', updateRef);
    if (!(0, ids_js_1.isChannelId)(body.channel_id))
        return ignored('MALFORMED_COMMAND', updateRef);
    if (!body.channel_id.startsWith('D'))
        return ignored('NOT_DIRECT', updateRef);
    const args = boundText(typeof body.text === 'string' ? body.text : '').split(/\s+/).filter((arg) => arg !== '');
    const input = { type: 'command', name: (match[1] ?? '').toLowerCase(), args };
    return { type: 'inbound', inbound: { ...envelopeOf(site, context, updateRef, body.user_id), input }, reply: { address: body.user_id } };
}
/**
 * A verified body: an Events API object (`url_verification`, `event_callback`), an interactivity payload (`block_actions`) or the
 * fields of a slash command (`slash_command`, built by `ingestSlackWebhook`). Any other shape is one `ignored` (never a throw).
 */
function parseSlackBody(body, site, context) {
    if (!isRecord(body))
        return [ignored('MALFORMED_BODY')];
    switch (body.type) {
        case 'url_verification': return [handshakeOf(body)];
        case 'event_callback': return [eventUpdate(body, site, context)];
        case 'block_actions': return [pressUpdate(body, site, context)];
        case 'slash_command': return [commandUpdate(body, site, context)];
        case 'app_rate_limited': return [ignored('APP_RATE_LIMITED')];
        default: return [ignored('UNSUPPORTED_UPDATE')];
    }
}
