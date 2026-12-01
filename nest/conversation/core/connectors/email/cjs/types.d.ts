/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ConnectorTracer, Redactor, WebhookRequest, WebhookVerdict } from '../../core/cjs/index.js';
import type { LinkSigner } from './links.js';
/** A file the host attaches: the connector only names it (`ref` is the host's opaque id); the sender adapter reads the bytes. */
export interface EmailAttachmentRef {
    readonly ref: string;
    readonly filename: string;
    readonly contentType: string;
    readonly size: number;
}
/** What the sender needs besides `to`, `subject` and `html`. */
export interface EmailSendOptions {
    /** Plain-text alternative. */
    readonly text: string;
    /** The `Message-ID` to give the message, without angle brackets (`vcc.<hex>@<domain>`): the adapter MUST honour it (threading and idempotence rest on it). */
    readonly messageId: string;
    /** Extra headers (`In-Reply-To`, `References`, `Auto-Submitted`, `List-Unsubscribe`…): single-line values, never user text. */
    readonly headers: Readonly<Record<string, string>>;
    readonly attachments: readonly EmailAttachmentRef[];
}
/**
 * The outcome of a send, the shape of vx-public's `SendEmailResult`. `error` is never read for its text (it may quote an
 * address); `responseCode` is the SMTP reply code when the adapter knows it.
 */
export interface EmailSendResult {
    readonly success: boolean;
    readonly messageId?: string;
    readonly error?: string;
    readonly responseCode?: number;
}
/**
 * The injected sender: positional like `EmailService.sendEmail(to, subject, html, options?)` (template rule: never a custom
 * transporter). The adapter in the host app maps `options` onto `EmailService` (headers, `Message-ID`, attachment bytes).
 */
export interface EmailSender {
    sendEmail(to: string, subject: string, html: string, options: EmailSendOptions): Promise<EmailSendResult>;
}
/** The host's footer for one recipient: markup limited like any other (see `sanitizeHtml`), and the one-click unsubscribe URL. */
export interface EmailFooter {
    readonly html: string;
    /** `https` URL of the host's unsubscribe route: written as `List-Unsubscribe`. */
    readonly unsubscribeUrl?: string;
    /** Also write `List-Unsubscribe-Post: List-Unsubscribe=One-Click` (RFC 8058): the host's route must accept that POST. */
    readonly oneClick?: boolean;
}
/** The host's footer slot; undefined = no footer. May throw (the delivery then fails `FOOTER_FAILED`). */
export type FooterProvider = (recipient: {
    readonly address: string;
}) => EmailFooter | undefined;
/** A file of an inbound mail, already stored by the host's relay: `ref` is the host's opaque id (never a URL). */
export interface InboundMailAttachment {
    readonly ref: string;
    readonly mime: string;
    readonly name: string;
    readonly size: number;
}
/** What every inbound adapter hands the connector: one received mail, normalised. Untrusted: the connector bounds every field. */
export interface InboundMail {
    /** The mail's own `Message-ID`, with or without angle brackets. */
    readonly messageId: string;
    /** `From`: an address or `Name <address>`. */
    readonly from: string;
    readonly inReplyTo?: string;
    readonly references?: readonly string[];
    /** The plain-text part. A mail with only an html part is ignored (`NO_TEXT_PART`): the relay supplies the text. */
    readonly text?: string;
    readonly attachments?: readonly InboundMailAttachment[];
    /** `Auto-Submitted` header value, if any. */
    readonly autoSubmitted?: string;
    /** `Precedence` header value, if any. */
    readonly precedence?: string;
    /** `Return-Path` as received: `<>` (the null path of bounces and delivery reports) marks machine mail. Omit it when unknown. */
    readonly returnPath?: string;
    /** The mail's top-level content type is `multipart/report` (a delivery status notification or other report). */
    readonly isReport?: boolean;
    /** `List-Id` header value, if any: mailing-list traffic. */
    readonly listId?: string;
    /** Value of an `X-Autoreply` or `X-Autorespond` header, if any (vacation responders that predate `Auto-Submitted`). */
    readonly autoReplyHeader?: string;
    /**
     * The provider's verdicts on the sender (lower case: `pass`, `fail`…), when it gives them. `dmarcDomain` (optional): the
     * domain the DMARC verdict was judged on (`header.from` of `Authentication-Results`); when given, a mail whose `From`
     * mailbox has another domain is refused (`SENDER_AUTH_FAILED`).
     */
    readonly authentication?: {
        readonly dmarc?: string;
        readonly dkim?: string;
        readonly spf?: string;
        readonly dmarcDomain?: string;
    };
}
/**
 * The provider seam: how an inbound webhook is authenticated and how its body becomes `InboundMail`s. The generic adapter
 * (`HmacInboundAdapter`) is the one implemented; a provider with its own scheme writes another (README, « Fournisseurs »).
 * `verify` sees the raw bytes and headers only and runs before anything is read; `normalize` gets the parsed JSON of a
 * verified body and returns `[]` for anything it does not understand.
 */
export interface InboundMailAdapter {
    verify(request: WebhookRequest): WebhookVerdict;
    normalize(body: unknown): readonly InboundMail[];
}
/** The languages of the core's word table (`core/src/util/project/words.rs`). */
export type EmailNoticeLang = 'fr' | 'en';
export interface EmailConnectorConfig {
    /** The sending account, public (`mail1`): audience of the signed buttons and namespace of the `updateRef`s. `[A-Za-z0-9_.-]`, 64 at most. */
    readonly instance: string;
    readonly sender: EmailSender;
    readonly links: LinkSigner;
    readonly inbound: InboundMailAdapter;
    /** Domain of the minted Message-IDs: the host's sending domain, lower case. */
    readonly messageIdDomain: string;
    /** `emailKeys(master).messageIds`. */
    readonly messageIdKey: Uint8Array;
    /** Subject when the plan has no title (host-localised: the connector writes no user-facing text of its own). */
    readonly fallbackSubject: string;
    readonly subjectPrefix?: string;
    readonly footer?: FooterProvider;
    /** Masks the subject (default `maskKnownSecrets`; the plan arrives masked already). */
    readonly redactor?: Redactor;
    readonly tracer?: ConnectorTracer;
    /**
     * Largest total of the attachments of one mail (default 15 MiB). Beyond, the LARGEST files are not attached but named in
     * the body (`Pièce jointe : clip.mp4 (76 Mo)`) until the rest fits: the mail is still sent.
     */
    readonly maxAttachmentBytes?: number;
    /** Language of those body lines, the words of the core's projection table (default `fr`). */
    readonly noticeLang?: EmailNoticeLang;
    /** Most files taken from one inbound mail (default 10). */
    readonly maxInboundAttachments?: number;
    /**
     * Ignore a mail unless the relay said `authentication.dmarc: pass` (DEFAULT `true`, fail closed: the sender address is the
     * only identity an e-mail carries and anyone can write any `From`, so a mail with no verdict is not trusted to be from it).
     * `false` accepts a mail without a verdict (an explicit `fail` is still ignored): only for a relay that cannot give one, and
     * then the host must not let a reply act on behalf of the address alone. Relay obligation: README « Relais entrant ».
     */
    readonly requireSenderAuth?: boolean;
}
