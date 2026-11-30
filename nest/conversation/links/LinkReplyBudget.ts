/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

const HOUR_MS = 3_600_000;
/** Senders and chats remembered at most per budget (the oldest are forgotten first): a flood of fake senders cannot grow the memory. */
const KEYS_MAX = 2_000;

export interface ReplyBudgetLimits {
  perBotPerHour: number;
  perSenderPerHour: number;
  /** Least time between two answers to one chat. */
  chatSpacingMs: number;
}

export interface ReplyBudgetWho {
  /** The bot (instance) the message came through. */
  instance: string;
  /** Keyed reference of the sender. */
  senderRef: string;
  /** The chat the answer would go to. */
  chat: string;
}

/**
 * How much the bot may SAY to strangers who send it a `/start <code>` that opens nothing: at most `perBotPerHour` answers per bot and hour (the old AgentHub
 * poller's `START_REPLIES_PER_HOUR`), `perSenderPerHour` per sender, and `chatSpacingMs` between two answers to one chat. Process memory, sliding windows,
 * bounded: a restart forgets them (the poll of one bot is one process at a time, so the budget is per bot in practice). `allow` COUNTS the answer it
 * grants; a refused one counts for nothing, so a flood does not lock the budget for the hour.
 */
export class LinkReplyBudget {
  private readonly bots = new Map<string, number[]>();
  private readonly senders = new Map<string, number[]>();
  private readonly chats = new Map<string, number>();

  constructor(private readonly limits: ReplyBudgetLimits) {}

  /** True when an answer may go out now (and it is counted); false = consume the message silently. */
  allow(who: ReplyBudgetWho, now: number): boolean {
    const { perBotPerHour, perSenderPerHour, chatSpacingMs } = this.limits;
    const bot = recent(this.bots.get(who.instance), now);
    const sender = recent(this.senders.get(`${who.instance}|${who.senderRef}`), now);
    const last = this.chats.get(`${who.instance}|${who.chat}`);
    if (bot.length >= perBotPerHour || sender.length >= perSenderPerHour) return false;
    if (last !== undefined && now - last < chatSpacingMs) return false;
    keep(this.bots, who.instance, [...bot, now]);
    keep(this.senders, `${who.instance}|${who.senderRef}`, [...sender, now]);
    this.chats.delete(`${who.instance}|${who.chat}`);
    this.chats.set(`${who.instance}|${who.chat}`, now);
    while (this.chats.size > KEYS_MAX) this.chats.delete(this.chats.keys().next().value as string);
    return true;
  }
}

const recent = (times: number[] | undefined, now: number): number[] => (times ?? []).filter((at) => at > now - HOUR_MS);

function keep(map: Map<string, number[]>, key: string, times: number[]): void {
  map.delete(key);
  map.set(key, times);
  while (map.size > KEYS_MAX) map.delete(map.keys().next().value as string);
}
