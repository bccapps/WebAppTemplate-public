/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import type { Type } from '@nestjs/common';
import type { FilePort } from '../core/connectors/telegram/cjs';
import type { HttpClient } from '../core/connectors/core/cjs';
import { TELEGRAM_DEFAULTS } from './telegramConstants';

/** A bot the app wants to run. The token never travels here: only where the app keeps it. */
export interface TelegramBotSpec {
  /** Where the app's secret store keeps the token (`ConversationSecretStore.reveal(ref, ownerUserId, 'telegram.botToken')`). */
  secretRef: string;
  /** `null` = the operator's bot (registered as the channel's default, one only); a user id = that user's personal bot. */
  ownerUserId: number | null;
  /** The bot's public `@username` when the app knows it (the link screen builds `t.me/<username>?start=<code>`). */
  username?: string | null;
}

/** The app's list of bots (the operator's and the personal ones), read at start-up and again every `reconcileMs`. */
export interface TelegramBotSource {
  list(): Promise<TelegramBotSpec[]>;
}

/** The Telegram part of `ConversationModule.forRoot` options (all optional). */
export interface ConversationTelegramOptions {
  /** The app's bot list; without it the app calls `TelegramFleet.add / remove / sync` itself. */
  bots?: Type<TelegramBotSource>;
  /** The app's door to the bytes of the files a plan sends (`FilePort` of the connector). */
  files?: Type<FilePort>;
  /** An `HttpClient` of its own (default: the framework's `fetchHttpClient`, spaced per chat lane). */
  http?: Type<HttpClient>;
  leaseSeconds?: number;
  maxPersonalBots?: number;
  linkCodeTtlSeconds?: number;
  maxLinksPerBot?: number;
  /** Answers to unknown `/start <code>` per bot and hour (default 20, 0 = never answer). */
  startRepliesPerBotPerHour?: number;
}

/** The options once defaults and bounds are applied (injected as `CONVERSATION_TELEGRAM_OPTIONS`). */
export interface TelegramRuntimeOptions {
  leaseMs: number;
  idleMs: number;
  maxPersonalBots: number;
  reconcileMs: number;
  linkCodeTtlMs: number;
  maxPendingCodes: number;
  maxLinks: number;
  messageRefRetentionMs: number;
  startRepliesPerBotPerHour: number;
  startRepliesPerSenderPerHour: number;
  startReplySpacingMs: number;
  /** Silence past which the stored offset of a bot is dropped. */
  offsetStaleMs: number;
  /** Longest an app handler may take for one update (a third of the lease, so the lease is renewed well before it could lapse). */
  handlerTimeoutMs: number;
}

const within = (value: number | undefined, min: number, max: number, fallback: number): number => (value !== undefined && Number.isFinite(value) && value >= min && value <= max ? value : fallback);

export function resolveTelegramOptions(options: ConversationTelegramOptions = {}): TelegramRuntimeOptions {
  const leaseMs = within(options.leaseSeconds, 60, 900, TELEGRAM_DEFAULTS.leaseMs / 1000) * 1000;
  return {
    leaseMs,
    idleMs: Math.max(5_000, Math.min(TELEGRAM_DEFAULTS.idleMs, Math.floor(leaseMs / 3))),
    maxPersonalBots: within(options.maxPersonalBots, 0, 60, TELEGRAM_DEFAULTS.maxPersonalBots),
    reconcileMs: TELEGRAM_DEFAULTS.reconcileMs,
    linkCodeTtlMs: within(options.linkCodeTtlSeconds, 60, 3600, TELEGRAM_DEFAULTS.linkCodeTtlMs / 1000) * 1000,
    maxPendingCodes: TELEGRAM_DEFAULTS.maxPendingCodes,
    maxLinks: within(options.maxLinksPerBot, 1, 100, TELEGRAM_DEFAULTS.maxLinks),
    messageRefRetentionMs: TELEGRAM_DEFAULTS.messageRefRetentionMs,
    startRepliesPerBotPerHour: within(options.startRepliesPerBotPerHour, 0, 1000, TELEGRAM_DEFAULTS.startRepliesPerBotPerHour),
    startRepliesPerSenderPerHour: TELEGRAM_DEFAULTS.startRepliesPerSenderPerHour,
    startReplySpacingMs: TELEGRAM_DEFAULTS.startReplySpacingMs,
    offsetStaleMs: TELEGRAM_DEFAULTS.offsetStaleMs,
    handlerTimeoutMs: Math.floor(leaseMs / 3),
  };
}

export const CONVERSATION_TELEGRAM_OPTIONS = Symbol('CONVERSATION_TELEGRAM_OPTIONS');
/** The app's `TelegramBotSource`, when it gave one. */
export const CONVERSATION_TELEGRAM_BOT_SOURCE = Symbol('CONVERSATION_TELEGRAM_BOT_SOURCE');
/** The app's `FilePort`, when it gave one. */
export const CONVERSATION_TELEGRAM_FILES = Symbol('CONVERSATION_TELEGRAM_FILES');
/** The `HttpClient` the bots speak through. */
export const CONVERSATION_TELEGRAM_HTTP = Symbol('CONVERSATION_TELEGRAM_HTTP');
