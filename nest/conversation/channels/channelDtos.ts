/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

/** One linked account of the caller on a channel. Never the keyed reference nor the chat id: the id of the link, the bot, the `@handle` for her to recognise it. */
export interface ConversationChannelLinkDto {
  id: string;
  /** The bot the link was made through (its public id). */
  instance: string;
  label: string | null;
  createdAt: number;
}

/**
 * A bot the caller may link through: the operator's, or her own. Another user's bot is never listed. For a webhook channel (lots C9.1, C9.2) an instance of
 * the operator's: a Slack workspace (`username` = its public name), an inbound mailbox (`address` = where to write).
 */
export interface ConversationChannelBotDto {
  instance: string;
  scope: 'operator' | 'personal';
  /** The bot's `@username`, when known: the front builds `https://t.me/<username>?start=<code>`. A Slack workspace's name. */
  username: string | null;
  /** The public address to write to (an inbound mailbox, lot C9.1); absent or null for the other channels. */
  address?: string | null;
}

/** A channel as the caller sees it. */
export interface ConversationChannelDto {
  channel: string;
  /** True when at least one bot the caller may use runs in this deployment. */
  available: boolean;
  bots: ConversationChannelBotDto[];
  links: ConversationChannelLinkDto[];
}

/** The answer of `POST …/link-code`: the code is shown ONCE. */
export interface ConversationLinkCodeDto {
  code: string;
  /** Host ms. */
  expiresAt: number;
  instance: string;
  username: string | null;
  /** The public address to send the code to (an inbound mailbox, lot C9.1); absent for the other channels. */
  address?: string | null;
}
