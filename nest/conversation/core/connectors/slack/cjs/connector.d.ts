/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { AttachmentFetch, Connector, DeleteRequest, DeliveryResult, EditRequest, ExecuteOutcome, ExecuteRequest, FetchAttachmentOptions, HttpAnswer, HttpClient, ParseContext, ParsedUpdate, PressOrigin, Redactor, SeenRequest, VerifiedUpdate, WebhookRequest, WebhookVerdict } from '../../core/cjs/index.js';
/** The headers Slack signs a request with (`X-Slack-Signature`: `v0=<hex>`, `X-Slack-Request-Timestamp`: seconds). */
export declare const SIGNATURE_HEADER = "x-slack-signature";
export declare const TIMESTAMP_HEADER = "x-slack-request-timestamp";
/** Messages waiting for one workspace: beyond, a delivery is refused (`QUEUE_FULL`, transient) rather than queued for ever. */
export declare const MAX_QUEUED_PER_WORKSPACE = 20;
/** The answer to a Slack call that needs none of its own: an empty `200`. */
export declare const SLACK_ACK: HttpAnswer;
export interface SlackConnectorOptions {
    /** The bot token (`xoxb-…`): sent in the `Authorization` header only, kept private, never returned. */
    readonly token: string;
    /** The app's signing secret (Basic Information): verifies every webhook; kept private, never returned. */
    readonly signingSecret: string;
    /** The workspace (`T…`, or `E…` for an organisation install) the token belongs to: the connector's `instance`. A payload of another one is ignored. */
    readonly teamId: string;
    /** The app id (`A…`): when given, a payload of another app is ignored. */
    readonly appId?: string;
    readonly http: HttpClient;
    /** Masks the text this connector writes itself (the `acknowledge` notice); default `maskKnownSecrets`. The registry masks plans. */
    readonly redactor?: Redactor;
    /** Host ms, for the replay window of the signature (default `Date.now`). */
    readonly clock?: () => number;
}
export declare class SlackConnector implements Connector {
    #private;
    readonly channel = "slack";
    readonly profile = "slack";
    readonly instance: string;
    constructor(options: SlackConnectorOptions);
    /**
     * Slack's request signing (v0): `X-Slack-Signature` = `v0=` + hex HMAC-SHA256(signing secret, `v0:` + `X-Slack-Request-Timestamp` +
     * `:` + the raw body bytes), compared in constant time BEFORE anything is read; only then is the timestamp judged (a signed
     * request more than 5 minutes off the host's clock is `STALE_TIMESTAMP`: a replay). Missing header → `MISSING_SIGNATURE`.
     */
    verifyWebhook(request: WebhookRequest): WebhookVerdict;
    /**
     * Reads a verified body on the route the host declared (`request.endpoint`, absent = `events`): JSON for the Events API, the decoded
     * form for interactivity (`payload=`) and slash commands. Only called after `verifyWebhook` accepted the raw bytes; throws (so
     * `NOT_JSON`) for a body of another shape than its route's or for an endpoint that is not one of the three.
     */
    decodeBody(rawBody: Uint8Array, request: WebhookRequest): unknown;
    /** Every update but the handshake (whose `response` is the challenge) is answered with an empty `200` (`SLACK_ACK`): Slack retries what it does not hear back within 3 s. */
    parseUpdate(update: VerifiedUpdate, context: ParseContext): ParsedUpdate[];
    execute(request: ExecuteRequest): Promise<ExecuteOutcome>;
    edit(request: EditRequest): Promise<ExecuteOutcome>;
    delete(request: DeleteRequest): Promise<DeliveryResult>;
    /**
     * `Connector.acknowledge`: the acknowledgement Slack requires within 3 s is the HTTP 200 the HOST returns to the interactivity
     * request (before it runs the core): nothing to send, so no text → `skipped/ACK_IS_HTTP_200`. With a short notice → an ephemeral
     * message to the person who pressed (`origin.channel`, `origin.user`), bounded by its own 2 s deadline, outside the queue.
     */
    acknowledge(origin: PressOrigin, text?: string): Promise<DeliveryResult>;
    /** `Connector.markSeen`: outside the queue of the messages, like `typing`. Never throws. */
    markSeen(request: SeenRequest): Promise<DeliveryResult>;
    /** `Connector.fetchAttachment`: the bytes of an audio clip or file a person sent (`files.ts`), outside the queue. Needs `files:read`. */
    fetchAttachment(ref: string, options?: FetchAttachmentOptions): Promise<AttachmentFetch>;
}
