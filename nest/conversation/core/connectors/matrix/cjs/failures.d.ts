/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { DeliveryResult } from '../../core/cjs/index.js';
import type { MatrixFailure } from './api.js';
/** The wait a failure asks for: the `Retry-After` header first (the spec's way since v1.10), else the body's `retry_after_ms`. */
export declare function retryAfterOf(failure: MatrixFailure, nowMs: number): number | undefined;
export declare const isTokenRefused: (f: MatrixFailure) => boolean;
/**
 * The delivery result of a failed call: 429 / `M_LIMIT_EXCEEDED` `rateLimited` (+ `retryAfterMs`); 401, `M_UNKNOWN_TOKEN`,
 * `M_MISSING_TOKEN` `unauthorized` `TOKEN_INVALID` (the bot's credentials: every room stops); `M_FORBIDDEN` / 403
 * `permanent` `ROOM_FORBIDDEN` (THAT room refuses the bot — kicked, banned, not joined —, never `unauthorized`, which would stop
 * every room); 404 `NOT_FOUND`, 413 `TEXT_TOO_LONG`; other 4xx `permanent` `HTTP_<status>`; 5xx, 408 and no answer `transient`.
 */
export declare function failureResult(failure: MatrixFailure, nowMs: number): DeliveryResult;
/** True when a failure will pass by itself (a retry of the same call may succeed): no answer, 429, 5xx, 408. */
export declare function isTransient(failure: MatrixFailure): boolean;
/** The state code of a failed poll (what a settings page shows next to the channel): no secret, no text. */
export declare function pollCodeOf(failure: MatrixFailure): string;
/** The wait after `failures` failed polls in a row: 5 s, 10 s, 20 s… up to 15 minutes; never 0 (no tight loop on an error). */
export declare function backoffMs(failures: number): number;
