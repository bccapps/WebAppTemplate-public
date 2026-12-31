/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { AttachmentFetch, Connector, DeliveryResult, ExecuteOutcome, FetchAttachmentOptions, ExecuteRequest, HttpClient, ParseContext, ParsedUpdate, PressOrigin, Redactor, VerifiedUpdate, WebhookRequest, WebhookVerdict } from '../../core/cjs/index.js';
import type { TemplateRequest } from './sender.js';
import type { WindowPort } from './window.js';
/** The header Meta signs a notification with: `sha256=` + hex HMAC-SHA256(app secret, the raw body bytes). */
export declare const SIGNATURE_HEADER = "x-hub-signature-256";
/** Messages waiting for one number: beyond, a delivery is refused (`QUEUE_FULL`, transient) rather than queued for ever. */
export declare const MAX_QUEUED_PER_NUMBER = 50;
/** Default age beyond which a message (its own signed `timestamp`) is refused as a replay: 48 h (Meta's retry duration is to be confirmed: 36 h or up to 7 days). */
export declare const DEFAULT_MAX_MESSAGE_AGE_MS: number;
export interface WhatsAppConnectorOptions {
    /** The system user access token: sent in the `Authorization` header only, kept private, never returned. */
    readonly accessToken: string;
    /** The app secret (App settings): verifies every notification; kept private, never returned. */
    readonly appSecret: string;
    /** The verify token you typed in the webhook configuration: checked by the GET handshake; must differ from the app secret. */
    readonly verifyToken: string;
    /** The id of the business phone number (`phone_number_id`): the connector's `instance`. A notification of another number is ignored. */
    readonly phoneNumberId: string;
    /** The Graph API version in the URL (`v23.0`): the host chooses a current one (versions expire), the connector invents none. */
    readonly apiVersion: string;
    readonly http: HttpClient;
    /**
     * REQUIRED: how the host tells the 24-hour window (the time of a person's last message). The known window is the mechanism
     * (a closed one is refused before any call); Meta's own 131047, answered synchronously, is only a fallback (it usually accepts the
     * message and reports the failure later, in `statuses[]`).
     */
    readonly window: WindowPort;
    /** Masks the text this connector writes itself (the acknowledge notice, template parameters); default `maskKnownSecrets`. The registry masks plans. */
    readonly redactor?: Redactor;
    /** Host ms (default `Date.now`): the age of a message is judged against the receive time, `window` against this clock. */
    readonly clock?: () => number;
    /** Messages older than this are refused `STALE_MESSAGE` (default 48 h). */
    readonly maxMessageAgeMs?: number;
}
/** The answer of the GET handshake: `handshake` (answer 200 with `response` as `text/plain`) or `ignored` (answer 403). */
export type VerificationAnswer = Extract<ParsedUpdate, {
    type: 'handshake' | 'ignored';
}>;
export declare class WhatsAppConnector implements Connector {
    #private;
    readonly channel = "whatsapp";
    readonly profile = "whatsapp";
    readonly instance: string;
    constructor(options: WhatsAppConnectorOptions);
    /**
     * Meta's request signing: `X-Hub-Signature-256` = `sha256=` + hex HMAC-SHA256(app secret, the raw body bytes), compared in
     * constant time BEFORE anything is read. Meta signs no timestamp, so there is no age to judge here: replays are the job of the
     * message's own signed `timestamp` and of the core's dedupe on the stable `updateRef`. Missing header →
     * `MISSING_SIGNATURE`; anything but POST or the handshake GET → `BAD_METHOD`. A `GET` is Meta's verification handshake (N0c: the
     * query string is `WebhookRequest.query`): accepted only when `hub.mode` is `subscribe` and `hub.verify_token` is ours (constant
     * time; absent → `MISSING_SIGNATURE`, wrong → `BAD_SIGNATURE`) and the challenge has its plain shape (else `NOT_JSON`).
     */
    verifyWebhook(request: WebhookRequest): WebhookVerdict;
    /**
     * The webhook verification handshake (`GET` with `hub.mode`, `hub.verify_token`, `hub.challenge` in the query string): the
     * challenge is echoed only when the mode is `subscribe` and the verify token equals ours (constant time). Since N0c the host
     * can also pass the `GET` to `ingestWebhook` (`WebhookRequest.query`) and answer `httpAnswerOf(updates)`: both ways give the same
     * verdict. Here the host passes the decoded query (first value of each key), answers 200 `text/plain` with `response` for a
     * `handshake`, and 403 for an `ignored`. Unsigned: rate-limit it.
     */
    answerVerification(query: Readonly<Record<string, string | undefined>>): VerificationAnswer;
    /** A verified `GET` handshake becomes a private `Verification` (its challenge re-checked); a `POST` body is JSON, as by default. */
    decodeBody(rawBody: Uint8Array, request: WebhookRequest): unknown;
    parseUpdate(update: VerifiedUpdate, context: ParseContext): ParsedUpdate[];
    execute(request: ExecuteRequest): Promise<ExecuteOutcome>;
    /**
     * Sends a pre-approved template: what the host does when a delivery answered `failed/permanent/OUTSIDE_WINDOW`. The template
     * (name, language) must be approved in Meta Business Manager; `params` are its body variables in order (masked, one line each).
     * Never throws; `ExecuteOutcome.sent` holds the `wamid`. Not checked against the window, and billed by Meta.
     */
    sendTemplate(request: TemplateRequest): Promise<ExecuteOutcome>;
    /** `Connector.acknowledge`: WhatsApp needs none; with a short notice, a text message to the person who pressed (outside the queue, 2 s). */
    acknowledge(origin: PressOrigin, text?: string): Promise<DeliveryResult>;
    /** `Connector.fetchAttachment`: the bytes of a voice message or audio file a person sent (`files.ts`), outside the queue. */
    fetchAttachment(ref: string, options?: FetchAttachmentOptions): Promise<AttachmentFetch>;
}
