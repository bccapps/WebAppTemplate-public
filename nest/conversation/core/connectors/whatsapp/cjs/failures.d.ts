/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { DeliveryResult, HttpResponse } from '../../core/cjs/index.js';
/** The `OUTSIDE_WINDOW` code: Meta's 131047 (more than 24 h since the person last wrote) and the connector's own refusal when the host knows the window is closed. */
export declare const OUTSIDE_WINDOW = "OUTSIDE_WINDOW";
/**
 * The transient code of a send whose outcome is unknown: the non-idempotent `POST /messages` timed out or lost the connection, so
 * the message may or may not have been delivered. A relaunch may duplicate it; the host that cannot tolerate a duplicate tells this
 * code apart from the other transient ones (`QUEUE_FULL`, `WHATSAPP_UNAVAILABLE`: nothing was sent).
 */
export declare const SEND_UNCONFIRMED = "SEND_UNCONFIRMED";
/**
 * The ignored code of a failed delivery status (`statuses[]`, a message accepted earlier that Meta then could not deliver), by the
 * integer error code it carries (never the number or the message text): `STATUS_FAILED_OUTSIDE_WINDOW` (131047, more than 24 h since
 * the person wrote), `STATUS_FAILED_UNDELIVERABLE` (131026 recipient cannot receive it, 131049 Meta chose not to deliver, 131050
 * the person opted out, 130472 the number is in a Meta experiment), `STATUS_FAILED` otherwise. A later lot (N7b) maps them to
 * delivery events.
 */
export declare function statusFailureCode(code: number | undefined): string;
/** The numeric `error.code` of a Graph error body, or undefined (not JSON, no error object, a code that is not an integer). */
export declare const graphErrorCode: (body: string) => number | undefined;
/** The numeric `error.error_subcode` of a Graph error body, or undefined. */
export declare const graphErrorSubcode: (body: string) => number | undefined;
/**
 * The delivery result of a failed call. A known error code wins over the HTTP status (Meta answers 400 for a closed window as
 * for a bad parameter); `rateLimited` carries `Retry-After` when sent. Without a known code: no answer, 429, 5xx, 401 / 403 and
 * any other status as `classifyHttp` classes them (`HTTP_<status>`). Never a message, a number or a token.
 */
export declare function failureResult(response: HttpResponse, nowMs: number): DeliveryResult;
