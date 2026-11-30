"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SENDER_LABEL_MAX = void 0;
Object.defineProperty(exports, "isChannelRef", { enumerable: true, get: function () { return isChannelRef; } });
Object.defineProperty(exports, "isLangTag", { enumerable: true, get: function () { return isLangTag; } });
Object.defineProperty(exports, "normalizeLang", { enumerable: true, get: function () { return normalizeLang; } });
Object.defineProperty(exports, "cleanSenderLabel", { enumerable: true, get: function () { return cleanSenderLabel; } });
Object.defineProperty(exports, "withCheckedMeta", { enumerable: true, get: function () { return withCheckedMeta; } });
const REF_SHAPE = /^[\x21-\x7e]{1,256}$/;
const LANG_SHAPE = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,3}$/;
/** Characters of a sender label kept (code points). */
exports.SENDER_LABEL_MAX = 64;
// Controls, line separators and bidi controls: a label is one plain line.
// eslint-disable-next-line no-control-regex
const LABEL_DROPPED = /[\u0000-\u001F\u007F-\u009F\u061C\u200E\u200F\u2028\u2029\u202A-\u202E\u2066-\u2069]+/g;
/** True for a channel ref the contract could hold (1-256 visible ASCII characters: a keyed hash, never a raw id with blanks). */
function isChannelRef(value) {
    return typeof value === 'string' && REF_SHAPE.test(value);
}
/** True for a language tag of the accepted form (lower-case primary subtag, `-` separators). */
function isLangTag(value) {
    return typeof value === 'string' && LANG_SHAPE.test(value);
}
/**
 * A channel's own language code (`pt-BR`, `fr_CA`, Telegram's `language_code`) in the accepted form (`pt-BR`, `fr-CA`:
 * `_` becomes `-`, the primary subtag lower case), or undefined when it is not a language tag. For a connector to call
 * before it sets `lang`.
 */
function normalizeLang(raw) {
    if (typeof raw !== 'string' || raw.length > 35)
        return undefined;
    const [primary = '', ...rest] = raw.replace(/_/g, '-').split('-');
    const tag = [primary.toLowerCase(), ...rest].join('-');
    return LANG_SHAPE.test(tag) ? tag : undefined;
}
/**
 * A sender label made safe: control, line-separator and bidi characters gone, blanks folded, trimmed, passed through the
 * redactor (a label is user text: a handle that looks like a key is masked), cut to `SENDER_LABEL_MAX` code points.
 * Undefined when nothing is left.
 */
function cleanSenderLabel(raw, redact) {
    const folded = raw.replace(LABEL_DROPPED, ' ').replace(/\s+/g, ' ').trim();
    const points = Array.from(redact(folded));
    const label = points.slice(0, exports.SENDER_LABEL_MAX).join('').trim();
    return label === '' ? undefined : label;
}
/** A sent time the contract could hold: a positive safe integer of ms (the year 3000 is 3.2e13, far under 2^53). */
function isSentAt(value) {
    return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}
function required(value, valid) {
    if (value !== undefined && !valid(value))
        throw new Error('malformed inbound metadata');
}
/**
 * The `inbound` update with its channel facts checked (a malformed ref, language or label THROWS: `ingest*` turns that
 * into `PARSE_FAILED`) and the label cleaned; any other kind of update as it is.
 */
function withCheckedMeta(update, redact) {
    if (update.type !== 'inbound')
        return update;
    const { messageRef, replyToRef, lang, senderLabel, forwarded, sentAt, ...rest } = update;
    required(messageRef, isChannelRef);
    required(replyToRef, isChannelRef);
    required(lang, isLangTag);
    required(senderLabel, (label) => typeof label === 'string');
    required(forwarded, (flag) => flag === true);
    required(sentAt, isSentAt);
    const label = senderLabel === undefined ? undefined : cleanSenderLabel(senderLabel, redact);
    return {
        ...rest,
        ...(messageRef === undefined ? {} : { messageRef }),
        ...(replyToRef === undefined ? {} : { replyToRef }),
        ...(lang === undefined ? {} : { lang }),
        ...(label === undefined ? {} : { senderLabel: label }),
        ...(forwarded === undefined ? {} : { forwarded }),
        ...(sentAt === undefined ? {} : { sentAt }),
    };
}
