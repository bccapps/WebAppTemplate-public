"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
Object.defineProperty(exports, "composeEmail", { enumerable: true, get: function () { return composeEmail; } });
const index_js_1 = require("../../core/cjs/index.js");
const attachments_js_1 = require("./attachments.js");
const html_js_1 = require("./html.js");
const ids_js_1 = require("./ids.js");
const subject_js_1 = require("./subject.js");
const fail = (failure, code) => ({ ok: false, failure, code });
const MIME = /^[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]{0,126}\/[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]{0,126}$/;
function attachmentOf(raw) {
    const valid = typeof raw.ref === 'string' && raw.ref.length > 0 && raw.ref.length <= 256 && !raw.ref.includes('://');
    if (!valid || !MIME.test(raw.mime) || !Number.isSafeInteger(raw.size) || raw.size < 0 || typeof raw.name !== 'string')
        return null;
    const base = raw.name.split(/[\\/]/).pop() ?? '';
    return { ref: raw.ref, filename: (0, ids_js_1.singleLine)(base, 200) || 'attachment', contentType: raw.mime, size: raw.size };
}
/** The files to attach and the ones over the cap (named in the body instead); an invalid file refuses the delivery. */
function attachmentsOf(plan, maxBytes) {
    const files = plan.attachments.flatMap((raw) => attachmentOf(raw) ?? []);
    if (files.length !== plan.attachments.length)
        return fail('permanent', 'ATTACHMENT_INVALID');
    return { ok: true, value: (0, attachments_js_1.splitByCap)(files, maxBytes) };
}
function linkOf(config, data) {
    try {
        const url = config.links.linkFor(data);
        return typeof url === 'string' && url.startsWith('https://') ? url : null;
    }
    catch {
        return null;
    }
}
/** The anchors of the signed actions, one per line, in plan order. */
function buttonsHtml(config, buttons) {
    const anchors = [];
    for (const { button, data } of buttons) {
        const url = linkOf(config, data);
        if (url === null)
            return fail('permanent', 'LINK_FAILED');
        anchors.push(`<a href="${(0, html_js_1.escapeHtml)(url)}">${(0, html_js_1.escapeHtml)((0, ids_js_1.singleLine)(button.label, 200))}</a>`);
    }
    return { ok: true, value: (0, html_js_1.sanitizeHtml)(anchors.join('\n')) };
}
function footerOf(config, address) {
    if (config.footer === undefined)
        return { ok: true, value: undefined };
    let footer;
    try {
        footer = config.footer({ address });
    }
    catch {
        return fail('transient', 'FOOTER_FAILED');
    }
    if (footer === undefined)
        return { ok: true, value: undefined };
    const unsubscribe = footer.unsubscribeUrl === undefined ? null : (0, index_js_1.validateTargetUrl)(footer.unsubscribeUrl, { admin: false, maxLength: 1024 });
    if (typeof footer.html !== 'string')
        return fail('permanent', 'FOOTER_INVALID');
    if (unsubscribe === null)
        return { ok: true, value: footer };
    if (!unsubscribe.ok || /[<>"\s]/.test(unsubscribe.url.href))
        return fail('permanent', 'FOOTER_INVALID');
    return { ok: true, value: { ...footer, unsubscribeUrl: unsubscribe.url.href } };
}
/**
 * The body of the e-mail. Only a plan that SAYS it is `html` is HTML (and then filtered); any other markup is text: every
 * chunk escaped, so a `<a href>` a user typed into a plain message stays literal text and never becomes a phishing link.
 * `notices` (the files left out of the mail) are appended as escaped lines.
 */
function bodyHtml(plan, notices) {
    const body = plan.markup === 'html' ? (0, html_js_1.sanitizeHtml)(plan.chunks.join('\n\n')) : plan.chunks.map(html_js_1.escapeHtml).join('\n\n');
    return [body, notices.map(html_js_1.escapeHtml).join('\n')].filter((part) => part !== '').join('\n\n');
}
function headersOf(thread, footer) {
    const headers = { 'Auto-Submitted': 'auto-generated', 'X-Auto-Response-Suppress': 'All' };
    if (thread !== null) {
        headers['In-Reply-To'] = `<${thread}>`;
        headers.References = `<${thread}>`;
    }
    if (footer?.unsubscribeUrl !== undefined) {
        headers['List-Unsubscribe'] = `<${footer.unsubscribeUrl}>`;
        if (footer.oneClick === true)
            headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
    }
    return headers;
}
function documentOf(subject, parts) {
    const block = (style, inner) => (inner === '' ? '' : `<div style="${style}">${inner}</div>`);
    const pre = 'white-space:pre-wrap;word-wrap:break-word';
    return `<!doctype html><html><head><meta charset="utf-8"><title>${(0, html_js_1.escapeHtml)(subject)}</title></head><body>`
        + `${block(pre, parts.body)}${block(`${pre};margin-top:1em`, parts.buttons)}${block(`${pre};margin-top:2em;font-size:smaller`, parts.footer)}</body></html>`;
}
/** The e-mail of `request`, or the class and code of the refusal. */
function composeEmail(config, request) {
    const { plan, target } = request;
    const recipient = (0, ids_js_1.mailboxOf)(target.address);
    if (recipient === null)
        return fail('permanent', 'BAD_RECIPIENT');
    if (plan.buttons.length !== request.buttons.length)
        return fail('permanent', 'BUTTONS_MISMATCH');
    const files = attachmentsOf(plan, config.maxAttachmentBytes);
    if (!files.ok)
        return files;
    const buttons = buttonsHtml(config, request.buttons);
    if (!buttons.ok)
        return buttons;
    const footer = footerOf(config, recipient.address);
    if (!footer.ok)
        return footer;
    const thread = (0, ids_js_1.bareMessageId)(target.thread);
    const prefix = config.subjectPrefix === undefined ? {} : { prefix: config.redact(config.subjectPrefix) };
    const subject = (0, subject_js_1.subjectOf)(plan, { fallback: config.fallbackSubject, redact: config.redact, reply: thread !== null, ...prefix });
    const notices = (0, attachments_js_1.noticeLines)(files.value.degraded, config.noticeLang, config.redact);
    const parts = { body: bodyHtml(plan, notices), buttons: buttons.value, footer: (0, html_js_1.sanitizeHtml)(config.redact(footer.value?.html ?? '')) };
    const options = {
        text: (0, html_js_1.htmlToText)([parts.body, parts.buttons, parts.footer].filter((part) => part !== '').join('\n\n')),
        messageId: (0, ids_js_1.mintMessageId)(config.messageIdKey, config.messageIdDomain, config.instance, request.key),
        headers: headersOf(thread, footer.value),
        attachments: files.value.kept,
    };
    return { ok: true, value: { to: recipient.address, subject, html: documentOf(subject, parts), options, links: request.buttons.length } };
}
