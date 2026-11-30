/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { messageRawId } from '../core/connectors/telegram/cjs';
import type { PressBindingRule } from '../host/pressBindings';

/** The channel kind of the Telegram connector. */
export const TELEGRAM_CHANNEL = 'telegram';

/**
 * The press rule of Telegram (`PressBindings.register`): the origin facts of a `callback_query` press are `from` (the pressing account),
 * `chat` and `message`; the raw id of a message is the connector's own `messageRawId(bot, chat, message)`, so the refs the host stores for what it
 * sent are the refs the press computes (the bot is part of the raw id: two bots' chats never collide).
 */
export const TELEGRAM_PRESS_RULE: PressBindingRule = {
  accountFact: 'from',
  chatFact: 'chat',
  messageFact: 'message',
  messageRawId: (instance, chat, message) => messageRawId(instance, chat, message),
  sentRawId: (instance, chat, sent) => messageRawId(instance, chat, sent),
};

/** Defaults of the fleet and of the links; each can be set by `ConversationTelegramOptions`. */
export const TELEGRAM_DEFAULTS = {
  /** A poll lease: renewed before each poll and each update; must outlast a poll (40 s hard deadline) and the handling of one update. */
  leaseMs: 90_000,
  /** How long a worker that does not hold a bot's lease waits before asking again (so a dead owner is replaced within `leaseMs` + this). */
  idleMs: 30_000,
  /** Personal bots one process runs; the operator's bot comes on top (the registry allows 64 instances per channel). */
  maxPersonalBots: 50,
  /** Re-reads the bot list of the app (a bot added on another process). */
  reconcileMs: 30_000,
  /** The life of a link code (the core allows up to one hour). */
  linkCodeTtlMs: 600_000,
  /** Unused codes kept per (user, bot): one more drops the oldest. */
  maxPendingCodes: 5,
  /** Accounts one user may link through one bot. */
  maxLinks: 5,
  /** Age past which a sent-message reference is purged. */
  messageRefRetentionMs: 90 * 86_400_000,
  /**
   * Silence past which a stored poll offset is dropped. Bot API: « if there are no new updates for at least a week, then identifier of the next update
   * will be chosen randomly » (possibly below the offset: every update would be skipped). Six days, as the old AgentHub poller (`OFFSET_STALE_MS`).
   */
  offsetStaleMs: 6 * 86_400_000,
  /** Answers to a `/start <unknown code>` per bot and hour (the old poller's `START_REPLIES_PER_HOUR`): a stranger spamming codes never makes the bot talk much. */
  startRepliesPerBotPerHour: 20,
  /** The same, per sender (keyed reference). */
  startRepliesPerSenderPerHour: 5,
  /** Least time between two answers to one chat. */
  startReplySpacingMs: 5_000,
} as const;

/**
 * The largest `update_id` / offset accepted from outside (the app's migration): Telegram's ids are 32-bit counters (a random start included); a
 * larger number is a corrupted row that would silence a bot for good (the stored offset only goes up).
 */
export const MAX_UPDATE_OFFSET = 4_294_967_295;

/** Where a `telegram:<bot>:<update_id>` update reference ends: the Bot API `update_id`, or null for a reference of another shape. */
export function updateIdOf(updateRef: string | undefined): number | null {
  const match = updateRef === undefined ? null : /^telegram:[0-9]{1,20}:([0-9]{1,15})$/.exec(updateRef);
  return match === null ? null : Number(match[1]);
}
