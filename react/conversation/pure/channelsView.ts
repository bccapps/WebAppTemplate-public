/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// What the Telegram links panel shows, decided from the person's channels, the code just issued and the clock (no React here: testable without a DOM).
import { CONVERSATION_CHANNEL_ERROR_CODES, type ConversationChannelBotDto, type ConversationChannelDto, type ConversationChannelLinkDto, type ConversationLinkCodeDto } from '../types/conversationTypes';

export const TELEGRAM = 'telegram';
/** A code shown with less than this many seconds left is marked urgent. */
export const CODE_URGENT_SECONDS = 60;

const USERNAME = /^[A-Za-z0-9_]{3,64}$/;
const CODE = /^[A-Za-z0-9_-]{8,128}$/;

/** The person's Telegram channel, or null when the deployment has none. */
export function telegramChannelOf(channels: readonly ConversationChannelDto[] | null | undefined): ConversationChannelDto | null {
  return channelOf(channels, TELEGRAM);
}

/** One channel of the person (`slack`, `email`…), or null when the deployment has none. */
export function channelOf(channels: readonly ConversationChannelDto[] | null | undefined, name: string): ConversationChannelDto | null {
  return channels?.find((channel) => channel.channel === name) ?? null;
}

/**
 * Lots C9.1 to C9.6: the text the person sends from the account to link — Slack: `link <code>` in a direct message to the app; Discord: the module's
 * slash command `/vx link code:<code>` typed in a direct message with the bot (HTTP interactions: a plain message never reaches the hub); Matrix:
 * `!start <code>` in a direct room with the bot (the Matrix connector's command convention: Element keeps `/…` for itself); e-mail: the code alone (first line);
 * WhatsApp: `link <code>` as a plain message to the business number (the person's first message also opens her 24-hour window); Signal (lot C9.6,
 * experimental): `link <code>` as a plain message to the hub's dedicated number.
 */
export function linkMessageOf(channel: string, code: string): string {
  if (channel === 'email') return code;
  if (channel === 'discord') return `/vx link code:${code}`;
  return channel === 'matrix' ? `!start ${code}` : `link ${code}`;
}

/** The channels whose linking panel has words of its own; any other webhook channel uses Slack's. */
const WORDED_CHANNELS: readonly string[] = ['slack', 'email', 'discord', 'matrix', 'whatsapp', 'signal'];

/** The label key of a channel linked by code (`conversation.channels.<channel>.<key>`): Slack, e-mail, Discord, Matrix, WhatsApp and Signal have their words, any other channel Slack's. */
export function channelLabelKey(channel: string, key: string): string {
  return `conversation.channels.${WORDED_CHANNELS.includes(channel) ? channel : 'slack'}.${key}`;
}

/** `https://t.me/<bot>?start=<code>`, or null when the bot's name is unknown or either part has an unexpected shape (never a URL built from anything else). */
export function telegramDeepLink(username: string | null, code: string): string | null {
  if (!username || !USERNAME.test(username) || !CODE.test(code)) return null;
  return `https://t.me/${username}?start=${code}`;
}

/** The text the person sends to the bot when they cannot open the link. */
export function startCommandOf(code: string): string {
  return `/start ${code}`;
}

/** Whole seconds until `expiresAt` (host ms), never below 0. */
export function secondsUntil(expiresAt: number, now: number): number {
  return Math.max(0, Math.floor((expiresAt - now) / 1000));
}

/** `m:ss`. */
export function formatSeconds(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
}

/** A code is worth showing while it has not expired and no account was linked since it was asked for (the bot consumed it). */
export function codeUsable(code: Pick<ConversationLinkCodeDto, 'expiresAt'>, now: number, linksAtRequest: number, linksNow: number): boolean {
  return secondsUntil(code.expiresAt, now) > 0 && linksNow <= linksAtRequest;
}

export interface LinkRow {
  link: ConversationChannelLinkDto;
  /** The bot the account is linked through (absent when it no longer runs). */
  bot: ConversationChannelBotDto | null;
}

/** The linked accounts, oldest first, each with its bot. */
export function linkRowsOf(channel: ConversationChannelDto | null): LinkRow[] {
  if (!channel) return [];
  return [...channel.links].sort((a, b) => a.createdAt - b.createdAt).map((link) => ({ link, bot: channel.bots.find((bot) => bot.instance === link.instance) ?? null }));
}

/** The label key of a bot's scope. */
export function botScopeKey(scope: ConversationChannelBotDto['scope']): string {
  return scope === 'operator' ? 'conversation.channels.bot.operator' : 'conversation.channels.bot.personal';
}

/** `@name` of a bot, or its public id when its name is unknown. */
export function botNameOf(bot: Pick<ConversationChannelBotDto, 'username' | 'instance'>): string {
  return bot.username ? `@${bot.username}` : bot.instance;
}

/** The label key of an error code of the `channels` routes (any other: the generic one). */
export function channelErrorLabelKey(code: string): string {
  return `conversation.channels.error.${(CONVERSATION_CHANNEL_ERROR_CODES as readonly string[]).includes(code) ? code : 'UNKNOWN'}`;
}
