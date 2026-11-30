/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { DeliveryResult } from '../../core/cjs/index.js';
import type { CallReply } from './transport.js';
/** The transient code of a send whose outcome is unknown: no answer, a lost connection, an answer that cannot be read. A relaunch may duplicate it. */
export declare const SEND_UNCONFIRMED = "SEND_UNCONFIRMED";
/** The code of a captcha challenge (`proof required`) the daemon asked for: the host must surface it to an operator (README). */
export declare const PROOF_REQUIRED = "PROOF_REQUIRED";
/** The code of a recipient whose identity key changed (safety number): refused until a person verifies and trusts it. */
export declare const UNTRUSTED_IDENTITY = "UNTRUSTED_IDENTITY";
/** What reading an answer gives: the send time it names (or null), or a failure, with the challenge token a captcha request carries. */
export type SendInterpretation = {
    readonly ok: true;
    readonly timestamp: string | null;
} | {
    readonly ok: false;
    readonly result: DeliveryResult;
    readonly challenge?: string;
};
/** The response line of a `send`, as a delivery outcome. Never throws; an answer that is not a JSON-RPC answer is `SEND_UNCONFIRMED`. */
export declare function interpretSendReply(reply: CallReply): SendInterpretation;
/** The state code of a failed poll (what a settings page shows next to the channel): a fixed word, no path, no text. */
export declare function pollCodeOf(code: 'UNREACHABLE' | 'UNSAFE_ENDPOINT'): string;
/** The wait after `failures` failed polls in a row: 5 s, 10 s, 20 s… up to 15 minutes; never 0 (no tight loop on an error). */
export declare function backoffMs(failures: number): number;
