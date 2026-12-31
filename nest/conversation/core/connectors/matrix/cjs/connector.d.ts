/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { AddressGuard, AttachmentFetch, Connector, ConnectorTracer, DeleteRequest, DeliveryResult, EditRequest, ExecuteOutcome, ExecuteRequest, FetchAttachmentOptions, HttpClient, ParseContext, ParsedUpdate, Redactor, SeenRequest, VerifiedUpdate, WebhookRequest, WebhookVerdict } from '../../core/cjs/index.js';
import type { MatrixNotices, PollHealth } from './syncer.js';
import type { MatrixBatch } from './syncBody.js';
/** Deliveries waiting for one room: beyond, a delivery is refused (`QUEUE_FULL`, transient) rather than queued for ever. */
export declare const MAX_QUEUED_PER_ROOM = 20;
export interface MatrixConnectorOptions {
    /** The homeserver's client-server base URL (`https://matrix.example.org`): `https`, no path, no query, no credentials. */
    readonly homeserver: string;
    /** The bot account's access token: kept private, sent only in the `Authorization: Bearer` header. */
    readonly accessToken: string;
    /** The bot account (`@bot:example.org`): its own events are never read. */
    readonly userId: string;
    /** The audience / namespace of this connector; default derived from `userId` (`bot:example.org`), required when it cannot be. */
    readonly instance?: string;
    /** Where `/sync` resumes (the host persisted `connector.since`); absent = primes from now (no history is read). */
    readonly since?: string | null;
    /**
     * Net guard: only the administrator mode (`allowPrivate`: a homeserver on a private network). Stricter than the other connectors'
     * (`strictPrivate`): `http` only when every address of the name is private or loopback (the bearer token never crosses the Internet
     * in clear), and link-local / cloud-metadata addresses (`169.254.0.0/16`, `fe80::/10`, `fd00:ec2::254`) stay refused.
     */
    readonly guard?: {
        readonly allowPrivate?: boolean;
    };
    /** `direct` (default): join direct invites of unencrypted rooms, reject the others; `never`: leave every invite to the host. */
    readonly autoJoin?: 'direct' | 'never';
    /** Server names a person may invite the bot from AND a direct room's person may be on (`example.org`); absent = any server of the federation. */
    readonly allowedServers?: readonly string[];
    /** The host's translated texts shown when a room is refused. */
    readonly notices?: MatrixNotices;
    readonly tracer?: ConnectorTracer;
    /** Masks the text this connector writes itself (the notices); default `maskKnownSecrets`. The registry masks plans. */
    readonly redactor?: Redactor;
    /** Host clock, ms (default `Date.now`), for `Retry-After` dates. */
    readonly now?: () => number;
}
/** TESTS ONLY (not exported by `index.ts`): a connector over a fake client, or over the real guarded client with a test resolver. */
export declare function matrixConnectorForTests(options: MatrixConnectorOptions, seam: {
    readonly http?: HttpClient;
    readonly guard?: AddressGuard;
}): MatrixConnector;
/** The guard of a connector over the real network: the system resolver and the framework's ranges, and the strict administrator mode (see `AddressGuard.strictPrivate`). */
export declare const matrixGuardOf: (allowPrivate: boolean) => AddressGuard;
/**
 * The homeserver base URL without a trailing slash; throws (without echoing the value) when it is not a bare https origin, or, in
 * the administrator mode, when it is an IP literal the strict guard refuses (a metadata address, a public address over `http`): a
 * name is judged when the socket connects (it cannot be resolved here).
 */
export declare function homeserverBase(value: string, allowPrivate: boolean): string;
export declare class MatrixConnector implements Connector {
    #private;
    readonly channel = "matrix";
    readonly profile = "matrix";
    readonly instance: string;
    constructor(options: MatrixConnectorOptions);
    /** The `/sync` token every handed-on batch came before: persist it to resume after a restart (opaque, not secret). */
    get since(): string | null;
    pollHealth(): PollHealth;
    /** Polling only: an application service's pushed transactions would be another lot. Refused before any read. */
    verifyWebhook(_request: WebhookRequest): WebhookVerdict;
    poll(): Promise<MatrixBatch>;
    parseUpdate(update: VerifiedUpdate, context: ParseContext): ParsedUpdate[];
    /** The bytes of an audio a person sent (`InboundEvent.input.ref`), from the bot's own homeserver. Never throws. */
    fetchAttachment(ref: string, options?: FetchAttachmentOptions): Promise<AttachmentFetch>;
    execute(request: ExecuteRequest): Promise<ExecuteOutcome>;
    edit(request: EditRequest): Promise<ExecuteOutcome>;
    delete(request: DeleteRequest): Promise<DeliveryResult>;
    /** `Connector.markSeen`: outside the queue of the messages, like `typing`. Never throws. */
    markSeen(request: SeenRequest): Promise<DeliveryResult>;
    /** `GET /account/whoami`: `sent` when the token is this bot's; `ACCOUNT_MISMATCH` when it belongs to another account. */
    checkAccount(): Promise<DeliveryResult>;
}
