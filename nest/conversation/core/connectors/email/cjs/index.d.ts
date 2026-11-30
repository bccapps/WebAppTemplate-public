/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
export { EmailConnector } from './connector.js';
export { HmacInboundAdapter, mailOfBody } from './generic.js';
export type { HmacInboundOptions } from './generic.js';
export { escapeHtml, htmlToText, sanitizeHtml } from './html.js';
export { HKDF_LABEL_EMAIL_LINKS, HKDF_LABEL_EMAIL_MESSAGE_IDS, bareMessageId, emailKeys, isOwnMessageId, mailboxOf, mintMessageId } from './ids.js';
export type { EmailKeys, Mailbox } from './ids.js';
export { HmacLinkSigner } from './links.js';
export type { HmacLinkSignerOptions, LinkRefusal, LinkSigner, LinkVerdict } from './links.js';
export { mailRawId } from './inbound.js';
export { classifySend } from './outbound.js';
export { INBOUND_MAX_CHARS, boundMailText, stripQuotedReply } from './reply.js';
export type { EmailAttachmentRef, EmailConnectorConfig, EmailFooter, EmailNoticeLang, EmailSendOptions, EmailSendResult, EmailSender, FooterProvider, InboundMail, InboundMailAdapter, InboundMailAttachment, } from './types.js';
