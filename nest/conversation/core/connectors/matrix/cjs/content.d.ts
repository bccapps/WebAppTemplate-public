/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { RenderPlan } from '../../core/cjs/index.js';
/** A Matrix event is 65 536 bytes at most as the homeserver stores it (spec « Size limits »); the content keeps a margin. */
export declare const MAX_CONTENT_BYTES = 60000;
declare const HTML_FORMAT = "org.matrix.custom.html";
export interface MessageContent {
    readonly msgtype: 'm.text' | 'm.notice';
    readonly body: string;
    readonly format?: typeof HTML_FORMAT;
    readonly formatted_body?: string;
    readonly 'm.mentions': Readonly<Record<string, never>>;
    readonly 'm.relates_to'?: Readonly<Record<string, unknown>>;
    readonly 'm.new_content'?: MessageContent;
}
/** The message of one chunk: html sanitised with its plain body, or plain text alone. */
export declare function textContent(chunk: string, markup: RenderPlan['markup']): MessageContent;
/** The same content without a sound: `m.notice`, which the push rules every account starts with never notify (`.m.rule.suppress_notices`). */
export declare function silentContent(content: MessageContent): MessageContent;
/** A fixed notice of the host (an encrypted room is refused): `m.notice`, plain, never a ping. */
export declare function noticeContent(text: string): MessageContent;
/** Without its html when it is too large; null when even the plain body is (the chunk is refused, `TEXT_TOO_LONG`). */
export declare function fitted(content: MessageContent): MessageContent | null;
/** A new message in the channel's own thread (`ChannelTarget.thread` = the thread's root event). */
export declare function inThread(content: MessageContent, root: string | undefined): MessageContent;
/** The edit of `original` to `next` (spec « Event replacements »): `* ` fallback for clients that do not edit, `m.new_content` for those that do. */
export declare function editContent(original: string, next: MessageContent): MessageContent;
/** An edit that fits: with html if it can, else plain throughout; null when even that is too large. */
export declare function fittedEdit(original: string, next: MessageContent): MessageContent | null;
export {};
