/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ParsedUpdate } from './connector.js';
import type { Redactor } from './redaction.js';
/** The optional facts of an `inbound` update. Refs come from `ParseContext.refOf`; the label is personal data, never traced. */
export interface InboundMeta {
    /** Keyed ref of the channel's id of THIS message (`refOf(<raw message id>)`), so a later reply or edit can name it. */
    readonly messageRef?: string;
    /** Keyed ref of the channel's id of the message this one answers, same raw-id convention as `messageRef`. */
    readonly replyToRef?: string;
    /** The sender's language as the channel says it: `^[a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}$` (the core's language-key form). */
    readonly lang?: string;
    /** A display label for a linking UI (`@handle`): bounded, redacted, personal data, NEVER written in a trace. */
    readonly senderLabel?: string;
    /**
     * `true` when the channel says this message was FORWARDED (Telegram `forward_origin`, an automatic forward, or one posted
     * through an inline bot, `via_bot`: not authored by the sender; Discord: an audio file that is not a voice message recorded there): its author and time are not the sender's now, so a host's « who spoke, when » guard (a voice note that authorises an action) must not trust it. Absent = the
     * channel did not say so (never `false`: a connector that cannot tell leaves it out, which a host must read as « unknown »).
     */
    readonly forwarded?: true;
    /** The ms epoch the channel says the message was SENT (Telegram `message.date`): a note waiting in a backlog is old by it. A channel claim, never the receive time (`InboundEvent.t`). */
    readonly sentAt?: number;
}
/** Characters of a sender label kept (code points). */
export declare const SENDER_LABEL_MAX = 64;
/** True for a channel ref the contract could hold (1-256 visible ASCII characters: a keyed hash, never a raw id with blanks). */
export declare function isChannelRef(value: unknown): value is string;
/** True for a language tag of the accepted form (lower-case primary subtag, `-` separators). */
export declare function isLangTag(value: unknown): value is string;
/**
 * A channel's own language code (`pt-BR`, `fr_CA`, Telegram's `language_code`) in the accepted form (`pt-BR`, `fr-CA`:
 * `_` becomes `-`, the primary subtag lower case), or undefined when it is not a language tag. For a connector to call
 * before it sets `lang`.
 */
export declare function normalizeLang(raw: unknown): string | undefined;
/**
 * A sender label made safe: control, line-separator and bidi characters gone, blanks folded, trimmed, passed through the
 * redactor (a label is user text: a handle that looks like a key is masked), cut to `SENDER_LABEL_MAX` code points.
 * Undefined when nothing is left.
 */
export declare function cleanSenderLabel(raw: string, redact: Redactor): string | undefined;
/**
 * The `inbound` update with its channel facts checked (a malformed ref, language or label THROWS: `ingest*` turns that
 * into `PARSE_FAILED`) and the label cleaned; any other kind of update as it is.
 */
export declare function withCheckedMeta(update: ParsedUpdate, redact: Redactor): ParsedUpdate;
