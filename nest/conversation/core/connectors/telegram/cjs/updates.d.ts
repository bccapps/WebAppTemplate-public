/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ParseContext, ParsedUpdate, VerifiedVia } from '../../core/cjs/index.js';
/** Text kept from one message (Telegram allows 4096): vx-public bounds an inbound text to 4000 code points. */
export declare const INBOUND_MAX_CHARS = 4000;
/** Who and where a connector speaks for: what an update is stamped with. */
export interface UpdateSite {
    readonly channel: string;
    readonly profile: string;
    readonly instance: string;
}
/** True for the shape of a `/start` link code (20-64 characters of `[A-Za-z0-9_-]`): the host, not the connector, redeems it. */
export declare function isLinkCode(value: string): boolean;
/** The text of a message, stripped of control characters, trimmed, cut to `max` code points (the last becomes `…`). */
export declare function boundText(text: string, max?: number): string;
/**
 * The raw id the host and the connector hash for the channel's own message (`refOf(messageRawId(instance, chat, message))`):
 * an `edit`'s `target.messageId`, the `messageRef` and the `replyToRef` of an inbound update carry that keyed ref, never the
 * triple. The BOT is part of it: Telegram numbers the messages of each private chat on its own, and the same person talks
 * to the operator's bot and to a personal bot in two chats whose `message_id`s collide, so a ref without the bot would point
 * a reply at the other bot's card. A host that kept the `sent` message ids of a delivery (`ExecuteOutcome.sent`: the bare
 * `message_id`) hashes the same raw id from the instance it sent through (`registry` record) and the chat it sent to, so it
 * can resolve a `replyToRef` to the card it answers.
 */
export declare function messageRawId(instance: string, chatId: string, messageId: string): string;
/** One raw update. An update with no usable `update_id` carries no `updateRef` (the host cannot dedupe what it cannot name). */
export declare function parseOneUpdate(update: unknown, site: UpdateSite, context: ParseContext): ParsedUpdate;
/**
 * A verified body: one update object from the webhook, the array of a `getUpdates` batch from a poll. Any other shape is
 * one `ignored` (never a throw).
 */
export declare function parseTelegramBody(body: unknown, via: VerifiedVia, site: UpdateSite, context: ParseContext): ParsedUpdate[];
