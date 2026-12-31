/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { Connector, ExecuteOutcome, ExecuteRequest, ParseContext, ParsedUpdate, VerifiedUpdate, WebhookRequest, WebhookVerdict } from '../../core/cjs/index.js';
import type { AttachmentFetch, ConnectorTracer, FetchAttachmentOptions } from '../../core/cjs/index.js';
import { SignalAccountGuard } from './accountGuard.js';
import type { PollHealth, SignalBatch } from './poller.js';
import type { SignalTransport } from './transport.js';
/** Deliveries waiting for the account: beyond, a delivery is refused (`QUEUE_FULL`, transient) rather than queued for ever. */
export declare const MAX_QUEUED = 50;
/** Default spacing between two sends, ms: an unofficial client that bursts is what Signal rate-limits. */
export declare const DEFAULT_SEND_SPACING_MS = 1000;
/** The smallest spacing accepted, ms: a connector that may send faster than this is the burst Signal limits (the constructor throws below it). */
export declare const MIN_SEND_SPACING_MS = 250;
export interface SignalConnectorOptions {
    /** MUST be `true`: the host states it knows this connector is unofficial and may get the number banned (the constructor throws otherwise). */
    readonly acceptUnofficialRisk: true;
    /** The line to the daemon (`connectSignalTransport('unix:/…')`, or the host's own): the connector starts nothing and opens nothing. */
    readonly transport: SignalTransport;
    /** The number the daemon speaks as (E.164): sent as `account` in each request and used to recognise our own messages. Private: never written out. */
    readonly account: string;
    /** The audience / namespace of this connector (`hub1`): 1-64 of `[A-Za-z0-9_.:-]`, and never 7 digits in a row (not a phone number). */
    readonly instance: string;
    /** The ACI (UUID) of the bot account (REQUIRED: the constructor throws without it): its own messages are ignored by UUID, sending to it is refused, and a sent message can be named. */
    readonly selfUuid: string;
    /** Put `account` in each request (default true: needed by a multi-account daemon). */
    readonly accountParam?: boolean;
    /**
     * The daemon serves several accounts: a notification must carry `params.account` (the bot's number) to be read; one that names no
     * account is ignored `NO_ACCOUNT` instead of being taken for ours. Default false: a single-account daemon may omit it.
     */
    readonly multiAccount?: boolean;
    /**
     * The account number the host holds for this connector (E.164, normally equal to `account`; not with `multiAccount`, whose daemon
     * legitimately serves others). A notification that names ANOTHER account is dropped and counted (`diagnostics()`), the rest of its batch
     * is kept (ours is not lost), and the poll reports the issue `ACCOUNT_MISMATCH` (`pollHealth().lastCode`, failures 0). Exact comparison, no
     * normalisation: signal-cli writes numbers in E.164, as the constructor requires. Never written out.
     * ACCOUNT GUARD: once a mismatch was seen, every SEND is refused `unauthorized/ACCOUNT_MISMATCH` (no call to the daemon, no number anywhere) until
     * a poll batch with no foreign notification names the expected account, or the connector is rebuilt (in memory, like the captcha guard). A
     * single-account daemon names its account only in what it receives: before the first notification nothing can be verified.
     */
    readonly expectedAccount?: string;
    /**
     * Where the mismatch is remembered. A host whose send line and poll line are two connectors of ONE account gives both the same guard (the sends
     * of the account then stop when its poll line sees the mismatch). Default: a private guard (the connector that polls is the one that sends).
     */
    readonly accountGuard?: SignalAccountGuard;
    /** Start with a captcha challenge pending (the host persisted it: sends are refused `PROOF_REQUIRED` until `clearChallenge()`). `onChallenge` is not called for it. */
    readonly initialChallenge?: boolean;
    /**
     * Called with `true` ONCE when a challenge becomes active and with `false` once when `clearChallenge()` really clears one (never twice
     * in the same state, never for `initialChallenge`). No token, no text: the host persists the boolean. A callback that throws (or returns a
     * rejected promise) is swallowed and counted (`diagnostics().challengeCallbackErrors`).
     */
    readonly onChallenge?: (active: boolean) => void;
    /** How long one poll waits for a message (ms, default 20 s). */
    readonly pollWaitMs?: number;
    /** Minimum time between two sends (ms, a finite number of at least 250: the constructor throws below; default 1 s). */
    readonly sendSpacingMs?: number;
    readonly tracer?: ConnectorTracer;
    /** Host ms (default `Date.now`). */
    readonly clock?: () => number;
    /** Sleeps (default `setTimeout`): tests inject a fake. */
    readonly wait?: (ms: number) => Promise<void>;
}
/**
 * A captcha challenge the daemon asked for. `token` is what an operator passes to `signal-cli submitRateLimitChallenge`; it is
 * absent when the daemon asked for proof (`PROOF_REQUIRED`) without giving one: the account is blocked all the same (fail safe).
 */
export interface PendingChallenge {
    readonly token?: string;
    readonly at: number;
}
/** Counters for a settings page or a log line: numbers only, nothing that names a person or an account. */
export interface ConnectorDiagnostics {
    /** Notifications dropped because they named another account than `expectedAccount`. */
    readonly accountMismatches: number;
    /** Calls of `onChallenge` that threw or rejected. */
    readonly challengeCallbackErrors: number;
}
export declare class SignalConnector implements Connector {
    #private;
    readonly channel = "signal";
    readonly profile = "signal";
    readonly instance: string;
    readonly experimental: true;
    constructor(options: SignalConnectorOptions);
    /** The bytes of an audio a person sent (`InboundEvent.input.ref`), asked from the daemon. Never throws. */
    fetchAttachment(ref: string, options?: FetchAttachmentOptions): Promise<AttachmentFetch>;
    /** Poll state for a settings page: failures in a row, the fixed word of the last, the wait before the next poll. */
    pollHealth(): PollHealth;
    /** Counters: dropped account mismatches, failed `onChallenge` calls. */
    diagnostics(): ConnectorDiagnostics;
    /**
     * OPERATOR ONLY. The captcha challenge the daemon last asked for (`PROOF_REQUIRED`), or null: pass its token to
     * `signal-cli submitRateLimitChallenge --challenge <token> --captcha <signalcaptcha://…>`. It is a credential-like value: show it to
     * an operator on a protected screen, never log it. Not part of any result, trace or serialisation of the connector. A
     * `PROOF_REQUIRED` answer WITHOUT a token blocks the account just the same (`token` absent): the object is there, the
     * operator solves the challenge by other means and calls `clearChallenge()`.
     */
    pendingChallenge(): PendingChallenge | null;
    /**
     * OPERATOR ONLY, and the ONLY way a challenge ends: a later success does not clear it. While a challenge is pending, `execute` gives
     * up every delivery as `unauthorized/PROOF_REQUIRED` WITHOUT calling the daemon (hammering a blocked account only deepens the
     * limit); the host resends them after this call. Call it once the operator solved (or gave up) the challenge.
     */
    clearChallenge(): void;
    /** The daemon pushes to a local socket; nothing reaches this connector over HTTP. Refused before any read. */
    verifyWebhook(_request: WebhookRequest): WebhookVerdict;
    poll(): Promise<SignalBatch>;
    parseUpdate(update: VerifiedUpdate, context: ParseContext): ParsedUpdate[];
    /** Never throws (a bug is a transient failure the core relaunches). */
    execute(request: ExecuteRequest): Promise<ExecuteOutcome>;
}
