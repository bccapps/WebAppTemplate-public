"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
Object.defineProperty(exports, "mailRawId", { enumerable: true, get: function () { return mailRawId; } });
Object.defineProperty(exports, "parseMail", { enumerable: true, get: function () { return parseMail; } });
const index_js_1 = require("../../core/cjs/index.js");
const ids_js_1 = require("./ids.js");
const reply_js_1 = require("./reply.js");
/** The raw id behind a keyed message ref (`refOf(mailRawId(messageId))`): the lower-case bare Message-ID, which the host also hashes from each `sent` ref. */
function mailRawId(messageId) {
    return `mid:${messageId.toLowerCase()}`;
}
const MIME = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/;
const MAX_NAME_BYTES = 255;
const ignored = (code, updateRef) => (updateRef === undefined ? { type: 'ignored', code } : { type: 'ignored', code, updateRef });
/** A header value that says « yes »: present, not empty, not `no`. */
function flagged(value) {
    const flag = value?.trim().toLowerCase() ?? '';
    return flag !== '' && flag !== 'no';
}
/** The null reverse-path (`<>`, or nothing between the brackets): bounces and delivery reports. */
function nullReturnPath(returnPath) {
    return returnPath !== undefined && returnPath.replace(/[<>\s]/g, '') === '';
}
function isAutomatic(mail, sender) {
    if (flagged(mail.autoSubmitted) || flagged(mail.autoReplyHeader) || (mail.listId?.trim() ?? '') !== '')
        return true;
    if (mail.isReport === true || nullReturnPath(mail.returnPath))
        return true;
    if (/^(?:bulk|junk|list|auto_reply)$/i.test(mail.precedence?.trim() ?? ''))
        return true;
    return /^(?:mailer-daemon|postmaster)@/.test(sender.normalized);
}
/**
 * Refused: no `dmarc: pass` (when required) or an explicit `fail`; or a verdict the relay says it judged on ANOTHER domain
 * than the mailbox read here (`dmarcDomain`, optional echo of the `header.from` it evaluated, compared case-insensitively).
 */
function senderRefused(mail, sender, requireAuth) {
    const { dmarc, dmarcDomain } = mail.authentication ?? {};
    if (dmarcDomain !== undefined && dmarcDomain.toLowerCase() !== (0, ids_js_1.mailboxDomain)(sender))
        return true;
    return requireAuth ? dmarc !== 'pass' : dmarc === 'fail';
}
/** The Message-ID of an e-mail of ours this one answers: `In-Reply-To` first, then `References` from the last. */
function threadHint(mail, domain) {
    const candidates = [mail.inReplyTo, ...[...(mail.references ?? [])].reverse()];
    for (const candidate of candidates) {
        const id = (0, ids_js_1.bareMessageId)(candidate);
        if (id !== null && (0, ids_js_1.isOwnMessageId)(id, domain))
            return id;
    }
    return undefined;
}
function byteBounded(text, maxBytes) {
    let out = Array.from(text);
    while (out.length > 0 && Buffer.byteLength(out.join(''), 'utf8') > maxBytes)
        out = out.slice(0, -1);
    return out.join('');
}
function attachmentInput(file, maxBytes) {
    const mime = file.mime.toLowerCase();
    const refOk = file.ref.length >= 1 && file.ref.length <= 256 && !file.ref.includes('://') && !/[\p{Cc}\s]/u.test(file.ref);
    if (!refOk || !MIME.test(mime) || !Number.isSafeInteger(file.size) || file.size < 0 || file.size > maxBytes)
        return null;
    const base = (0, ids_js_1.singleLine)(file.name.split(/[\\/]/).pop() ?? '', MAX_NAME_BYTES);
    return { type: 'attachment', ref: file.ref, mime, name: byteBounded(base, MAX_NAME_BYTES) || 'attachment', size: file.size };
}
function inbound(scope, suffix, input, replyToRef) {
    const updateRef = (0, index_js_1.namespacedUpdateRef)(scope.settings.channel, scope.settings.instance, `${scope.base}${suffix}`);
    return {
        type: 'inbound', inbound: { ...scope.envelope, updateRef, input }, reply: scope.reply, messageRef: scope.messageRef,
        ...(replyToRef === undefined ? {} : { replyToRef }),
    };
}
function updatesOf(mail, scope, hint) {
    const updates = [];
    const text = (0, reply_js_1.stripQuotedReply)(mail.text ?? '');
    if (text !== '')
        updates.push(inbound(scope, '', { type: 'text', text }, hint));
    (mail.attachments ?? []).slice(0, scope.settings.maxFiles).forEach((file, index) => {
        const input = attachmentInput(file, scope.settings.maxFileBytes);
        const ref = (0, index_js_1.namespacedUpdateRef)(scope.settings.channel, scope.settings.instance, `${scope.base}.a${index}`);
        updates.push(input === null ? ignored('ATTACHMENT_REFUSED', ref) : inbound(scope, `.a${index}`, input));
    });
    return updates;
}
/** One inbound mail as parsed updates (pure: same mail, same updates). */
function parseMail(mail, settings, context) {
    const sender = (0, ids_js_1.mailboxOf)(mail.from);
    const messageId = (0, ids_js_1.bareMessageId)(mail.messageId);
    if (messageId === null)
        return [ignored('NO_MESSAGE_ID')];
    const base = context.refOf(mailRawId(messageId));
    const ref = (0, index_js_1.namespacedUpdateRef)(settings.channel, settings.instance, base);
    if (sender === null)
        return [ignored('BAD_SENDER', ref)];
    if (isAutomatic(mail, sender))
        return [ignored('AUTO_REPLY', ref)];
    if (senderRefused(mail, sender, settings.requireSenderAuth))
        return [ignored('SENDER_AUTH_FAILED', ref)];
    const envelope = { t: context.t, channel: settings.channel, surface: settings.profile, trust: 'untrusted', sender: { ref: context.refOf(sender.normalized), assurance: 'none' } };
    const own = threadHint(mail, settings.messageIdDomain);
    const scope = { settings, envelope, base, reply: { address: sender.address, thread: messageId }, messageRef: base };
    const updates = updatesOf(mail, scope, own === undefined ? undefined : context.refOf(mailRawId(own)));
    if (updates.length > 0)
        return updates;
    return [ignored(mail.text === undefined ? 'NO_TEXT_PART' : 'EMPTY_REPLY', ref)];
}
