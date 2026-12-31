"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.daemonAccountOf = exports.MAX_NOTIFICATIONS = exports.BATCH_KIND = void 0;
Object.defineProperty(exports, "readNotification", { enumerable: true, get: function () { return readNotification; } });
Object.defineProperty(exports, "parseNotification", { enumerable: true, get: function () { return parseNotification; } });
Object.defineProperty(exports, "parseSignalBody", { enumerable: true, get: function () { return parseSignalBody; } });
const index_js_1 = require("../../core/cjs/index.js");
const files_js_1 = require("./files.js");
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
const AUDIO = /^audio\/[a-z0-9.+-]{1,64}/i;
/** A file name kept (code points). */
const NAME_MAX = 128;
/** The first attachment of a data message when it is audio with a usable id (the only file read); null otherwise. */
function audioOf(data) {
    const [file] = Array.isArray(data.attachments) ? data.attachments : [];
    if (!isRecord(file) || !(0, files_js_1.isAttachmentId)(file.id) || typeof file.contentType !== 'string' || !AUDIO.test(file.contentType))
        return null;
    return file;
}
/** The sender's file name, cleaned; `voice` when there is none or it names the sender. */
function nameOf(raw, envelope, uuid) {
    const name = typeof raw === 'string' ? (0, format_js_1.boundCodePoints)((0, format_js_1.boundText)(raw).replace(/\s+/g, ' '), NAME_MAX) : '';
    const number = typeof envelope.sourceNumber === 'string' ? envelope.sourceNumber.replace('+', '') : '';
    return name === '' || name.toLowerCase().includes(uuid) || (number !== '' && name.includes(number)) ? 'voice' : name;
}
/**
 * A voice note or an audio file, with the words beside it. A file that is not a voice note may be of any day and of anyone: it is marked
 * `forwarded`, as a forwarded message is (signal-cli says nothing of forwarding itself; without `isVoiceNote`, nothing says it was recorded now).
 */
function audioUpdate(data, file, located, site, context) {
    if (data.viewOnce === true)
        return ignored('VIEW_ONCE', located.updateRef);
    const size = typeof file.size === 'number' && Number.isSafeInteger(file.size) && file.size >= 0 && file.size < 1e15 ? file.size : 0;
    const caption = (0, format_js_1.boundText)(typeof data.message === 'string' && data.message !== '' ? data.message : typeof file.caption === 'string' ? file.caption : '');
    const input = {
        type: 'attachment', ref: (0, files_js_1.attachmentRefOf)(size, file.id), mime: AUDIO.exec(file.contentType)?.[0].toLowerCase() ?? 'audio/aac',
        name: nameOf(file.filename, located.envelope, located.uuid), size, ...(caption === '' ? {} : { caption }),
    };
    const meta = { messageRef: context.refOf((0, ids_js_1.messageRawId)(located.uuid, located.at)), ...replyToOf(data, context), ...labelOf(located.envelope) };
    const forwarded = file.isVoiceNote === true ? {} : { forwarded: true };
    return { type: 'inbound', inbound: { ...envelopeOf(site, context, located), input }, reply: { address: located.uuid }, ...meta, ...forwarded };
}
/** A data message of the envelope (or inside an edit): the 1:1 text it carries as an input, or the code of why it is ignored. */
function dataUpdate(data, located, site, context) {
    const problem = dataProblem(data);
    if (problem !== null)
        return ignored(problem, located.updateRef);
    const audio = audioOf(data);
    if (audio !== null)
        return audioUpdate(data, audio, located, site, context);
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
/** Messages one receipt is read for. */
const MAX_READ = 100;
/**
 * A READ receipt of ours (`isRead`, or `isViewed` for a voice message; people send them only when they share them): who, and the send times of the messages
 * they read, as the refs a quote of them would hash (`messageRawId(<our own ACI>, <send time>)`: without `selfUuid` they cannot be named). Null: a delivery
 * receipt, or nothing usable.
 */
function receiptUpdate(receipt, located, site, context) {
    const { selfUuid: self } = site;
    if ((receipt.isRead !== true && receipt.isViewed !== true) || self === undefined || !Array.isArray(receipt.timestamps))
        return null;
    const messageRefs = receipt.timestamps.filter(ids_js_1.isSignalTimestamp).slice(0, MAX_READ).map((at) => context.refOf((0, ids_js_1.messageRawId)(self, at)));
    return messageRefs.length === 0 ? null : { type: 'receipt', envelope: envelopeOf(site, context, located), messageRefs };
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
    const receipt = isRecord(envelope.receiptMessage) ? receiptUpdate(envelope.receiptMessage, located, site, context) : null;
    return receipt ?? ignored(otherKind(envelope), located.updateRef);
}
/** The longest account text read (an E.164 number is 16): a longer one is not a shape this package knows. */
const ACCOUNT_MAX = 64;
const isReceive = (notification) => isRecord(notification) && notification.method === 'receive';
const isSubscriptionId = (value) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
/**
 * Reads the two shapes of a `receive` notification, or null for any other. Automatic (`on-start`, `on-connection`):
 * `params: { envelope, account? }`. Manual (after `subscribeReceive`): `params: { subscription: <integer>, result: { envelope, account? } }`,
 * and nothing else beside them: a mix of both, a non-integer subscription or a non-text account is an unknown shape.
 */
function readNotification(notification) {
    if (!isReceive(notification) || !isRecord(notification.params))
        return null;
    const { params } = notification;
    const manual = params.subscription !== undefined;
    if (manual ? !isSubscriptionId(params.subscription) || params.envelope !== undefined || params.account !== undefined : params.result !== undefined)
        return null;
    const holder = manual ? params.result : params;
    if (!isRecord(holder) || !isRecord(holder.envelope))
        return null;
    const { account } = holder;
    if (account === undefined)
        return { envelope: holder.envelope };
    return typeof account === 'string' && account !== '' && account.length <= ACCOUNT_MAX ? { envelope: holder.envelope, account } : null;
}
/** The account a notification names (`account`, either shape), or undefined: none named, or an unknown shape. For the poller's account check. */
const daemonAccountOf = (notification) => readNotification(notification)?.account;
Object.defineProperty(exports, "daemonAccountOf", { enumerable: true, get: function () { return daemonAccountOf; } });
/** Another account's notification (multi-account daemon) is `OTHER_ACCOUNT`; none named while `multiAccount` is set, `NO_ACCOUNT`; else null. */
function accountProblem(account, site) {
    if (account === undefined)
        return site.multiAccount === true ? 'NO_ACCOUNT' : null;
    return account === site.account ? null : 'OTHER_ACCOUNT';
}
/**
 * One `receive` notification, either shape. Anything that is not a `receive` notification is `UNSUPPORTED_NOTIFICATION`, a `receive` of an
 * unknown shape `UNKNOWN_SHAPE`, another account's `OTHER_ACCOUNT`, one that names no account in `multiAccount` mode `NO_ACCOUNT`. The account
 * the notification named, when it did, is on the update as `daemonAccount`.
 */
function parseNotification(notification, site, context) {
    if (!isReceive(notification))
        return ignored('UNSUPPORTED_NOTIFICATION');
    const read = readNotification(notification);
    if (read === null)
        return ignored('UNKNOWN_SHAPE');
    const problem = accountProblem(read.account, site);
    const update = problem === null ? parseEnvelope(read.envelope, site, context) : ignored(problem);
    return read.account === undefined ? update : { ...update, daemonAccount: read.account };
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
