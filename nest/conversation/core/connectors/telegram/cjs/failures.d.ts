/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { DeliveryResult } from '../../core/cjs/index.js';
import type { BotFailure, DownloadOutcome } from './botApi.js';
/**
 * The delivery result of a failed call: 429 `rateLimited` (+ `retryAfterMs`), 401 / 404 `unauthorized` `TOKEN_INVALID`,
 * 403 `permanent` `BOT_BLOCKED` (the person blocked the bot, or it was removed: THAT chat is unreachable, the bot's own
 * credentials are fine, so never `unauthorized`, which would stop every chat of the bot), other 4xx
 * `permanent` (with a code when the description names a known cause, else `HTTP_<status>`), 5xx and no answer `transient`.
 */
export declare function failureResult(failure: BotFailure): DeliveryResult;
/** The state code of a failed poll (what a settings page shows next to the channel): no secret, no text. */
export declare function pollCodeOf(failure: BotFailure): string;
/** The wait after `failures` failed polls in a row: 5 s, 10 s, 20 s… up to 15 minutes; never 0 (no tight loop on an error). */
export declare function backoffMs(failures: number): number;
/** The wait a failed poll asks for: the backoff, or Telegram's own `retry_after` when it is longer. */
export declare function pollDelayMs(failures: number, failure: BotFailure | undefined): number;
/**
 * The result of a file download that did not give bytes. Not `failureResult`: on this endpoint a 400 / 403 / 404 means THE FILE is gone
 * or not reachable (expired path, removed), not that the bot's token is wrong; 401 is the token, 429 a wait, 5xx and no answer
 * transient, a body past the bound `FILE_TOO_LARGE` (permanent: asking again gets the same file), a client that returned no
 * bytes `BINARY_UNSUPPORTED` (an adapter that cannot carry them), a path that is not a Telegram file path `BAD_FILE_PATH`.
 */
export declare function downloadFailureResult(outcome: Exclude<DownloadOutcome, {
    ok: true;
}>): DeliveryResult;
