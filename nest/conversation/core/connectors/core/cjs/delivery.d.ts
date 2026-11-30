/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { DeliveryResult, FailureClass } from './types.js';
import type { HttpResponse } from './http.js';
import type { Redactor } from './redaction.js';
/** True for a code the contract accepts (its shape only). */
export declare function isDeliveryCode(code: string): boolean;
/**
 * True for a code that is safe to write in a trace and to give the core: the contract's shape, nothing the redactor would change (a
 * token shaped like a code, `123456789:AAH…`), and no long random run (a link code, a secret). A connector's `code`
 * and `ignored.code` pass through it: a code is a fixed word of the connector, never a value taken from the channel.
 */
export declare function isSafeCode(code: unknown, redact?: Redactor): code is string;
export declare function sentResult(code?: string): DeliveryResult;
export declare function failedResult(failure: FailureClass, code: string, retryAfterMs?: number): DeliveryResult;
/** `Retry-After` (seconds or an HTTP date) in ms, bounded; absent or unreadable = undefined. */
export declare function retryAfterMsOf(header: string | undefined, nowMs: number): number | undefined;
/**
 * The usual classification of an HTTP answer: 2xx `sent`; 429 `rateLimited`; 408, 5xx and no answer `transient` (429, 408
 * and 5xx carry `Retry-After` as `retryAfterMs`); 401 / 403 `unauthorized`; any other status (4xx, a 3xx the client did
 * not follow) `permanent`. A client error is `permanent` when no retry can change it (`PERMANENT_CLIENT_CODES`: the
 * guard, the URL, a redirect), else `transient` (timeout, network, oversized answer). Code `HTTP_<status>` or the
 * client's code. A channel whose API answers 200 with an error inside (Telegram `ok: false`, Slack `ok: false`) refines it.
 */
export declare function classifyHttp(response: HttpResponse, nowMs: number): DeliveryResult;
/**
 * A connector's result made contract-safe before it reaches the core: not an object, or a status / failure class the
 * contract does not know, is `CONNECTOR_RESULT_INVALID`; a code that is not `isSafeCode` is replaced
 * (`CONNECTOR_CODE_INVALID`: what it said is dropped, it might be a message or a token); `failed` always has a class;
 * `failure` and `retryAfterMs` only where they belong; `retryAfterMs` a bounded whole number.
 */
export declare function sanitizeResult(result: unknown, redact?: Redactor): DeliveryResult;
