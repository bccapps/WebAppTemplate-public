/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { DeliveryResult } from '../../core/cjs/index.js';
import type { DiscordFailure } from './discordApi.js';
/**
 * The delivery result of a failed call: 429 `rateLimited` (+ `retryAfterMs`), 401 on the bot's own credentials `unauthorized`
 * `TOKEN_INVALID` (every channel stops), 403 and the other 4xx `permanent` with the cause as code (a user who closed their DMs, a
 * channel the bot cannot see: THAT target is unreachable, the bot is fine; never `unauthorized`, the lesson of Telegram's 403),
 * 5xx and no answer `transient` (with `Retry-After` when sent). `nowMs` is the connector's clock (an HTTP-date `Retry-After`).
 */
export declare function failureResult(failure: DiscordFailure, nowMs: number): DeliveryResult;
