/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { Connector, DeleteRequest, DeliveryResult, EditRequest, ExecuteOutcome, ExecuteRequest, HttpClient, ParseContext, ParsedUpdate, PressOrigin, Redactor, VerifiedUpdate, WebhookRequest, WebhookVerdict } from '../../core/cjs/index.js';
import type { InteractionNotices } from './answers.js';
/** The headers Discord signs a request with: the signature (hex Ed25519) and the timestamp it was made at. */
export declare const SIGNATURE_HEADER = "x-signature-ed25519";
export declare const TIMESTAMP_HEADER = "x-signature-timestamp";
/** Messages waiting for one application: beyond, a delivery is refused (`QUEUE_FULL`, transient) rather than queued for ever. */
export declare const MAX_QUEUED_PER_APPLICATION = 20;
/** Discord mandates no window; a signed request more than 5 minutes off the host's clock is a replay (the same as Slack). */
export declare const REPLAY_WINDOW_MS = 300000;
export interface DiscordConnectorOptions {
    /** The bot token: sent in the `Authorization: Bot …` header only, kept private, never returned. */
    readonly token: string;
    /** The application's public key (General Information, 64 hex characters): verifies every webhook; kept private, never returned. */
    readonly publicKey: string;
    /** The application id (a snowflake): the connector's `instance`. A payload of another application is ignored. */
    readonly applicationId: string;
    readonly http: HttpClient;
    /** Masks the text this connector writes itself (the `acknowledge` notice); default `maskKnownSecrets`. The registry masks plans. */
    readonly redactor?: Redactor;
    /** Host ms, for the replay window of the signature and the age of an interaction (default `Date.now`). */
    readonly clock?: () => number;
    /** `DiscordBot (<url>, <version>)`, the User-Agent Discord asks of bots (default: a placeholder, the host sets its own). */
    readonly userAgent?: string;
    /**
     * The host's two ephemeral sentences (`interactionNotices(received, refused)`). Given, every parsed command and ignored interaction
     * carries its HTTP answer (`ParsedUpdate.answer`, N0c) and the host answers with the framework's `httpAnswerOf(updates)`; absent,
     * only the press (`{"type":6}`) and the handshake carry one and the host words the rest (`interactionAnswer(updates, notices)`).
     */
    readonly notices?: InteractionNotices;
}
export declare class DiscordConnector implements Connector {
    #private;
    readonly channel = "discord";
    readonly profile = "discord";
    readonly instance: string;
    constructor(options: DiscordConnectorOptions);
    /**
     * Discord's request signing: `X-Signature-Ed25519` = hex Ed25519 signature of `X-Signature-Timestamp` + the raw body bytes,
     * checked against the application's public key BEFORE anything is read; only then is the timestamp judged (seconds; a signed
     * request more than 5 minutes off the host's clock is `STALE_TIMESTAMP`: a replay). Missing header → `MISSING_SIGNATURE`.
     * The host answers a refusal `401` (`refusalAnswer`): Discord checks that an endpoint does.
     */
    verifyWebhook(request: WebhookRequest): WebhookVerdict;
    /** Each update carries the HTTP answer of its interaction (`answerOf`): the framework's `httpAnswerOf(updates)` is what the host returns. */
    parseUpdate(update: VerifiedUpdate, context: ParseContext): ParsedUpdate[];
    execute(request: ExecuteRequest): Promise<ExecuteOutcome>;
    edit(request: EditRequest): Promise<ExecuteOutcome>;
    delete(request: DeleteRequest): Promise<DeliveryResult>;
    /**
     * `Connector.acknowledge`: the acknowledgement Discord requires within 3 s is the HTTP answer the HOST returns to the
     * interaction request (`{"type":6}`, the update's `answer`): nothing to send, so no text → `skipped/ACK_IS_HTTP_RESPONSE`. With a
     * short notice → an ephemeral follow-up of the interaction (the press origin carries its token in its secret slot), bounded by its own 2 s
     * deadline, outside the queue.
     */
    acknowledge(origin: PressOrigin, text?: string): Promise<DeliveryResult>;
}
