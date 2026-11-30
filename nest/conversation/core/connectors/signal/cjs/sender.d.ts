/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ConnectorTracer, ExecuteOutcome, ExecuteRequest } from '../../core/cjs/index.js';
import type { SignalTransport } from './transport.js';
export declare const MAX_TEXT_UNITS = 2000;
export declare const MAX_CHUNKS = 3;
/** The deadline of one `send` request (the daemon contacts Signal's servers and may retry), ms. */
export declare const SEND_TIMEOUT_MS = 30000;
export interface SenderOptions {
    readonly transport: SignalTransport;
    readonly account: string;
    readonly selfUuid?: string;
    /** Put `account` in each request (a multi-account daemon needs it; a single-account one is believed to accept it: to be confirmed). */
    readonly accountParam: boolean;
    readonly channel: string;
    /** Minimum time between two sends (ms): the unofficial client has no published rate, a burst is what gets a number limited. */
    readonly spacingMs: number;
    readonly wait: (ms: number) => Promise<void>;
    readonly clock: () => number;
    /** Called on every `PROOF_REQUIRED` answer, with the challenge token when the daemon gave one (it may not: the account is blocked either way). */
    readonly onChallenge: (token: string | undefined) => void;
    readonly tracer?: ConnectorTracer;
}
/** The recipient, as `send` takes it: a UUID (lower case) or an E.164 number; null for anything else (a username, a group, junk). */
export declare function recipientOf(address: unknown): string | null;
export declare class SignalSender {
    #private;
    constructor(options: SenderOptions);
    send(request: ExecuteRequest): Promise<ExecuteOutcome>;
}
