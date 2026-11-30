/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { Connector, ExecuteOutcome, ExecuteRequest, ParseContext, ParsedUpdate, Redactor, VerifiedUpdate, WebhookRequest, WebhookVerdict } from '../../core/cjs/index.js';
import { ConnectorTracer } from '../../core/cjs/index.js';
import type { AddressGuard } from '../../core/cjs/index.js';
/**
 * The host's secret store: the secrets in force for a target address (the URL the user gave), the CURRENT one first;
 * a second one only while a rotation overlaps. May be asynchronous. Never logged; a failure is `SECRET_STORE_FAILED`.
 */
export interface WebhookSecretStore {
    secretsFor(address: string): Promise<readonly string[]> | readonly string[];
}
/** What a host may say about the net guard: nothing but the administrator mode. */
export interface WebhookGuardOptions {
    readonly allowPrivate?: boolean;
}
export interface WebhookConnectorOptions {
    readonly secrets: WebhookSecretStore;
    /** The sender label (`InboundEvent`-side `instance`; default `default`): spaces the HTTP calls, never a secret. */
    readonly instance?: string;
    /**
     * The only net-guard choice there is. Default: `https` only, the system resolver, every blocked range refused at connection
     * time. `allowPrivate: true` lifts the ranges AND allows `http`, for ALL the targets of THIS connector instance: create one
     * connector (a distinct `instance`) for the targets of administrators and another, without it, for those of users. Only
     * `allowPrivate` is read: a resolver or a blocked-range test cannot be injected here (see `webhookConnectorForTests`).
     */
    readonly guard?: WebhookGuardOptions;
    /** Host clock, ms (default `Date.now`). */
    readonly now?: () => number;
    /** Hard deadline of one call, ms (default 10 000, at most 60 000). */
    readonly timeoutMs?: number;
    /** Largest request body, bytes (default 256 KiB); beyond, `PAYLOAD_TOO_LARGE` (permanent). */
    readonly maxRequestBytes?: number;
    /** Largest answer kept, bytes (default 16 KiB; the body is never used): beyond, `BODY_TOO_LARGE` (transient). */
    readonly maxResponseBytes?: number;
    /** Applied to every string of the envelope (default `maskKnownSecrets`). */
    readonly redactor?: Redactor;
    readonly tracer?: ConnectorTracer;
}
/**
 * TESTS ONLY. Not exported by `index.ts` (the package exposes `.` alone) and not an option: a connector for a test that needs
 * a name resolved to a local server. A production host has no way to replace the resolver or the blocked ranges.
 */
export declare function webhookConnectorForTests(options: WebhookConnectorOptions, guard: AddressGuard): WebhookConnector;
export declare class WebhookConnector implements Connector {
    #private;
    readonly channel = "webhook";
    readonly profile = "webhook";
    readonly instance: string;
    constructor(options: WebhookConnectorOptions);
    /** A webhook channel receives nothing: every call is refused (`NOT_SUPPORTED`), before any read. */
    verifyWebhook(_request: WebhookRequest): WebhookVerdict;
    /** No inbound: an update (only reachable through a forged call to `parseUpdate`) yields no event. */
    parseUpdate(update: VerifiedUpdate, _context: ParseContext): ParsedUpdate[];
    /** Never throws. `sent` carries the delivery key as the ref of what was sent (no channel message exists to name). */
    execute(request: ExecuteRequest): Promise<ExecuteOutcome>;
}
