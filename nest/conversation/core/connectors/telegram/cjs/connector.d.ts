/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ChannelTarget, Connector, ConnectorTracer, DeleteRequest, DeliveryResult, EditRequest, ExecuteOutcome, ExecuteRequest, HttpClient, ParseContext, ParsedUpdate, PressOrigin, Redactor, SecretRef, SeenRequest, VerifiedUpdate, WebhookRequest, WebhookVerdict } from '../../core/cjs/index.js';
import type { AttachmentFetch, BotIdentity, FetchAttachmentOptions, FilePort } from './files.js';
import type { PollHealth } from './poller.js';
import type { UploadFile, UploadOptions } from './uploads.js';
/** The header Telegram puts the `secret_token` of `setWebhook` in (Bot API 6.1). */
export declare const SECRET_HEADER = "x-telegram-bot-api-secret-token";
/** Messages waiting for one bot: beyond, a delivery is refused (`QUEUE_FULL`, transient) rather than queued for ever. */
export declare const MAX_QUEUED_PER_BOT = 20;
export interface TelegramConnectorOptions {
    /**
     * The bot's token (`<id>:<secret>`): kept private, never returned. Its public id is the connector's `instance`. A `SecretRef` (the
     * framework's opaque holder) works too and keeps the token out of any log or dump of this options object; the host reads
     * it from its secret store when it builds the connector (one connector per bot).
     */
    readonly token: string | SecretRef;
    readonly http: HttpClient;
    /** The `secret_token` given to `setWebhook` (1-256 characters of `[A-Za-z0-9_-]`); absent = polling only (`verifyWebhook`: NOT_SUPPORTED). */
    readonly webhookSecret?: string;
    /** Where `getUpdates` resumes (the host persisted `connector.offset`); absent = from what Telegram still holds. */
    readonly offset?: number | null;
    readonly tracer?: ConnectorTracer;
    /** Masks the text this connector writes itself (the `acknowledge` notice); default `maskKnownSecrets`. The registry masks plans. */
    readonly redactor?: Redactor;
    /**
     * The host's door to the bytes of a plan's attachments (`RenderAttachment.ref` = its opaque id). Without it a plan's files are
     * not sent (the text goes alone, `sent/ATTACHMENTS_SKIPPED`); with it they go after the text, each a photo (PNG / JPEG of 10 MB
     * at most) or a document, 50 MB at most.
     */
    readonly files?: FilePort;
    /** Largest file sent, bytes: at most (and by default) 50 MB, the Bot API's own limit. */
    readonly maxUploadBytes?: number;
}
export declare class TelegramConnector implements Connector {
    #private;
    readonly channel = "telegram";
    readonly profile = "telegram";
    readonly instance: string;
    constructor(options: TelegramConnectorOptions);
    /** The offset of the last `getUpdates` (everything below is confirmed): persist it to resume after a restart. */
    get offset(): number | null;
    /** Drops the offset kept here (see `Poller.resetOffset`): the next poll asks for whatever Telegram holds. Between two polls only. */
    resetOffset(): void;
    pollHealth(): PollHealth;
    verifyWebhook(request: WebhookRequest): WebhookVerdict;
    poll(): Promise<unknown>;
    parseUpdate(update: VerifiedUpdate, context: ParseContext): ParsedUpdate[];
    execute(request: ExecuteRequest): Promise<ExecuteOutcome>;
    edit(request: EditRequest): Promise<ExecuteOutcome>;
    delete(request: DeleteRequest): Promise<DeliveryResult>;
    /**
     * `Connector.acknowledge`: closes the progress bar of a pressed button (`origin.callbackQueryId` of the `press` update),
     * with an optional short notice. Not queued (Telegram wants the answer promptly) and bounded by its own 10 s HTTP deadline
     * (the host wraps it in `acknowledgePress` for a tighter one); a query that went stale is `failed/permanent/QUERY_EXPIRED`.
     */
    acknowledge(origin: PressOrigin, text?: string): Promise<DeliveryResult>;
    /** `Connector.typing`: outside the bot's queue. Never throws. */
    typing(target: ChannelTarget): Promise<DeliveryResult>;
    /** `Connector.markSeen`: outside the queue of the messages, like `typing`. Never throws. */
    markSeen(request: SeenRequest): Promise<DeliveryResult>;
    /**
     * `getMe`: the bot behind this connector's token (`id`, `@username`), to show and to link before a personal bot is registered.
     * Refused (`NOT_A_BOT`, `BOT_ID_MISMATCH`) when the answer is not this token's own bot; a bad token is `unauthorized/TOKEN_INVALID`.
     * Never throws; the token appears nowhere in the answer.
     */
    getMe(): Promise<BotIdentity>;
    /**
     * The bytes of the file an update named (`ref` = `InboundEvent.input.ref`, a `file_id`): `getFile`, then one bounded download
     * (`maxBytes`, 20 MB at most, judged on the declared size, while reading and on the bytes) under a hard deadline. The URL (token
     * inside) is built and checked in `BotApi` and never leaves it; failures are fixed codes (`FILE_TOO_LARGE`, `FILE_GONE`, `TIMEOUT`…). Never throws.
     */
    fetchAttachment(ref: string, options?: FetchAttachmentOptions): Promise<AttachmentFetch>;
    /**
     * Sends one file to `target` (a photo, a document or a voice note: `options.as`), in this bot's queue, refused before any call when
     * it is empty or past the size cap. `sent` = the message id. Never throws.
     */
    sendFile(target: ChannelTarget, file: UploadFile, options?: UploadOptions): Promise<ExecuteOutcome>;
    /** Registers the webhook (`url` HTTPS) with this connector's secret token; polling and a webhook exclude each other. */
    setWebhook(url: string): Promise<DeliveryResult>;
    deleteWebhook(): Promise<DeliveryResult>;
}
