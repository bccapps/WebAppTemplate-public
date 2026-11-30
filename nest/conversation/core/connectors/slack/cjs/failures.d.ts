/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { DeliveryResult } from '../../core/cjs/index.js';
import type { SlackFailure } from './slackApi.js';
/**
 * The delivery result of a failed call: HTTP 429 or `ratelimited` `rateLimited` (+ `retryAfterMs` from `Retry-After`, bounded to
 * an hour), `invalid_auth` / `token_revoked` / `account_inactive`… `unauthorized` `TOKEN_INVALID` (the bot's own credentials: every
 * channel stops), `channel_not_found` / `not_in_channel` / `msg_too_long` / `invalid_blocks`… `permanent` (retrying the same
 * delivery cannot help; THAT target is unreachable, the bot is fine), `fatal_error` / `internal_error` / 5xx / no answer
 * `transient` (with `Retry-After` when sent), any other `error` word `permanent` `SLACK_ERROR`.
 */
export declare function failureResult(failure: SlackFailure): DeliveryResult;
