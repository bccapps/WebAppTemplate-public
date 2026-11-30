"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_NOTIFICATIONS = exports.BATCH_KIND = void 0;
Object.defineProperty(exports, "parseNotification", { enumerable: true, get: function () { return parseNotification; } });
Object.defineProperty(exports, "parseSignalBody", { enumerable: true, get: function () { return parseSignalBody; } });
const index_js_1 = require("../../core/cjs/index.js");
const format_js_1 = require("./format.js");
const ids_js_1 = require("./ids.js");
/** The kind of the batch `poll()` returns and `parseUpdate` reads. */
exports.BATCH_KIND = 'vcc.signal.batch/1';
/** Notifications read from one batch (the poller never hands on more). */
exports.MAX_NOTIFICATIONS = 500;
/** A profile name kept as the sender's label before the framework cleans it (code points). */
const LABEL_MAX = 128;
function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
const ignored = (code, updateRef) => (updateRef === undefined ? { type: 'ignored', code } : { type: 'ignored', code, updateRef });
const present = (value) => value !== undefined && value !== null;
function envelopeOf(site, context, located) {
    return {
        t: context.t, channel: site.channel, surface: site.profile, trust: 'untrusted',
        sender: { ref: context.refOf((0, ids_js_1.userRawId)(site.instance, located.uuid)), assurance: 'none' }, updateRef: located.updateRef,
    };
}
/**
 * The profile name the sender chose: a label for a linking UI (cleaned, masked and bounded by the framework), never the number. A name
 * that is the sender's number, or holds 7 digits in a row once separators are removed (`+1 555 000 0001`), is dropped.
 */
function labelOf(envelope) {
    const name = envelope.sourceName;
    if (typeof name !== 'string' || name.trim() === '' || [...name].length > LABEL_MAX)
        return {};
    return name.trim() === envelope.sourceNumber || (0, ids_js_1.looksLikePhoneNumber)(name) ? {} : { senderLabel: name };
}
/** The keyed ref of the message a message quotes: its author and send time, when both have the right shape. The quoted TEXT is never read. */
function replyToOf(data, context) {
    const quote = data.quote;
    if (!isRecord(quote))
        return {};
    const author = (0, ids_js_1.uuidOf)(quote.authorUuid);
    return author !== null && (0, ids_js_1.isSignalTimestamp)(quote.id) ? { replyToRef: context.refOf((0, ids_js_1.messageRawId)(author, quote.id)) } : {};
}
/** Every field of a data message that says it belongs to a group (`groupInfo` is signal-cli's; the others are older or other forms): any one of them makes it not 1:1. */
const GROUP_MARKERS = ['groupInfo', 'groupV2', 'groupId', 'groupContext'];
/** Why a data message cannot be used as a 1:1 text (a code), or null: a group, a reaction, a remote deletion, a story reply. */
function dataProblem(data) {
    if (GROUP_MARKERS.some((key) => present(data[key])))
        return 'NOT_DIRECT';
    if (present(data.reaction))
        return 'REACTION_IGNORED';
    if (present(data.remoteDelete) || present(data.adminDelete))
        return 'DELETE_IGNORED';
    return present(data.storyContext) ? 'UNSUPPORTED_CONTENT' : null;
}
/** The code for a data message with no usable text: media, or nothing the connector reads. */
function noTextCode(data) {
    const media = (Array.isArray(data.attachments) && data.attachments.length > 0) || present(data.sticker);
    if (media)
        return 'MEDIA_UNSUPPORTED';
    return typeof data.message === 'string' ? 'EMPTY' : 'UNSUPPORTED_CONTENT';
}
function textUpdate(data, text, located, site, context) {
    const command = (0, format_js_1.commandOf)(text);
    const input = command === null ? { type: 'text', text } : { type: 'command', name: command.name, args: command.args };
    const meta = { messageRef: context.refOf((0, ids_js_1.messageRawId)(located.uuid, located.at)), ...replyToOf(data, context), ...labelOf(located.envelope) };
    return { type: 'inbound', inbound: { ...envelopeOf(site, context, located), input }, reply: { address: located.uuid }, ...meta };
}
/** A data message of the envelope (or inside an edit): the 1:1 text it carries as an input, or the code of why it is ignored. */
function dataUpdate(data, located, site, context) {
    const problem = dataProblem(data);
    if (problem !== null)
        return ignored(problem, located.updateRef);
    const text = typeof data.message === 'string' ? (0, format_js_1.boundText)(data.message) : '';
    return text === '' ? ignored(noTextCode(data), located.updateRef) : textUpdate(data, text, located, site, context);
}
/** An edit of the sender's OWN earlier message (the target id is built from the sender's UUID: another person's message cannot be named). */
function editUpdate(edit, located, site, context) {
    const data = edit.dataMessage;
    const target = edit.targetSentTimestamp;
    if (!isRecord(data) || !(0, ids_js_1.isSignalTimestamp)(target))
        return ignored('MALFORMED_ENVELOPE', located.updateRef);
    const problem = dataProblem(data);
    if (problem !== null)
        return ignored(problem, located.updateRef);
    const text = typeof data.message === 'string' ? (0, format_js_1.boundText)(data.message) : '';
    if (text === '')
        return ignored(noTextCode(data), located.updateRef);
    const envelope = envelopeOf(site, context, located);
    const messageId = context.refOf((0, ids_js_1.messageRawId)(located.uuid, target));
    const input = { type: 'edit', target: { messageId, author: envelope.sender.ref, at: target }, text };
    return { type: 'inbound', inbound: { ...envelope, input }, reply: { address: located.uuid }, messageRef: context.refOf((0, ids_js_1.messageRawId)(located.uuid, located.at)) };
}
/** The fixed code of an envelope that is neither a data message nor an edit. */
function otherKind(envelope) {
    if (present(envelope.receiptMessage))
        return 'RECEIPT_IGNORED';
    if (present(envelope.typingMessage))
        return 'TYPING_IGNORED';
    if (present(envelope.callMessage))
        return 'CALL_IGNORED';
    return present(envelope.storyMessage) ? 'STORY_IGNORED' : 'UNSUPPORTED_TYPE';
}
/** True for what our own account sent (the number of the daemon, or its UUID when the host named it). */
function isOwn(envelope, uuid, site) {
    return uuid === site.selfUuid || envelope.sourceNumber === site.account;
}
function parseEnvelope(envelope, site, context) {
    if (present(envelope.syncMessage))
        return ignored('SYNC_MESSAGE');
    const uuid = (0, ids_js_1.uuidOf)(envelope.sourceUuid);
    if (uuid === null)
        return ignored('NO_SENDER');
    const at = envelope.timestamp;
    if (!(0, ids_js_1.isSignalTimestamp)(at))
        return ignored('MALFORMED_ENVELOPE');
    if (isOwn(envelope, uuid, site))
        return ignored('OWN_ACCOUNT');
    const located = { uuid, at, envelope, updateRef: (0, index_js_1.namespacedUpdateRef)(site.channel, site.instance, context.refOf((0, ids_js_1.updateRawId)(uuid, at))) };
    if (isRecord(envelope.editMessage))
        return editUpdate(envelope.editMessage, located, site, context);
    if (isRecord(envelope.dataMessage))
        return dataUpdate(envelope.dataMessage, located, site, context);
    return ignored(otherKind(envelope), located.updateRef);
}
/** The envelope of a `receive` notification: `params.envelope` (daemon push), or `params.result.envelope` (subscription form, to be confirmed). */
function envelopeOfNotification(params) {
    if (isRecord(params.envelope))
        return params.envelope;
    return isRecord(params.result) ? params.result.envelope : undefined;
}
/** One `receive` notification: another account's (multi-account daemon) is `OTHER_ACCOUNT`, one that names none in `multiAccount` mode `NO_ACCOUNT`; anything that is not a notification with an envelope is ignored. */
function parseNotification(notification, site, context) {
    if (!isRecord(notification) || notification.method !== 'receive' || !isRecord(notification.params))
        return ignored('UNSUPPORTED_NOTIFICATION');
    const { params } = notification;
    if (params.account === undefined && site.multiAccount === true)
        return ignored('NO_ACCOUNT');
    if (params.account !== undefined && params.account !== site.account)
        return ignored('OTHER_ACCOUNT');
    const envelope = envelopeOfNotification(params);
    return isRecord(envelope) ? parseEnvelope(envelope, site, context) : ignored('MALFORMED_ENVELOPE');
}
/**
 * A verified body: the batch `poll()` built (`{ kind, notifications, skipped, dropped }`). Any other shape is one `ignored` (never a
 * throw). Lines the poller could not read (`skipped`) and lines the transport dropped (`dropped`) are each reported once.
 */
function parseSignalBody(body, site, context) {
    if (!isRecord(body) || body.kind !== exports.BATCH_KIND || !Array.isArray(body.notifications))
        return [ignored('MALFORMED_BODY')];
    const updates = body.notifications.slice(0, exports.MAX_NOTIFICATIONS).map((notification) => parseNotification(notification, site, context));
    if (typeof body.skipped === 'number' && body.skipped > 0)
        updates.push(ignored('UNREADABLE_LINES'));
    if (typeof body.dropped === 'number' && body.dropped > 0)
        updates.push(ignored('BACKLOG_DROPPED'));
    return updates;
}
