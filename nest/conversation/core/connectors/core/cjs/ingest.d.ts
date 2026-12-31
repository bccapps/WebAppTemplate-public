/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { Connector, ParseContext, ParsedUpdate } from './connector.js';
import type { Assurance, InboundEvent, Trust } from './types.js';
import type { Redactor } from './redaction.js';
import type { ConnectorTracer } from './trace.js';
import type { VerifiedVia, WebhookRefusal, WebhookRequest } from './webhook.js';
/** Bytes of a webhook body accepted before anything else (default). */
export declare const DEFAULT_MAX_WEBHOOK_BYTES: number;
/**
 * `CONNECTOR_GRANTED_TRUST`: an update that claims anything the host decides (trust, assurance, participant, a press, a
 * reply binding, a speaker, an `nlu`, another channel or surface, an `updateRef` outside the connector's namespace).
 * `PARSE_FAILED`: `parseUpdate` threw or returned something that is not a list of well-formed updates (an `inbound`
 * whose `messageRef` / `replyToRef` / `lang` / `senderLabel` is malformed included, and any `messageRef` / `replyToRef` /
 * `sender.ref` that `ParseContext.refOf` did not produce during that very parse: a ref is a keyed hash, never a value).
 * `POLL_FAILED` / `NOT_SUPPORTED`: the connector's own `poll` failed / the connector has none (or does not accept pre-authenticated
 * bodies); a failed poll also gives `detail`, the code the connector's error carried (`WEBHOOK_SET`, `TOKEN_INVALID`,
 * `RATE_LIMITED`, `NETWORK`…). `BAD_SOURCE`: a pre-authenticated body whose `source` the door does not vouch for.
 * An update whose `answer` (the HTTP answer for the call) or `ignored.reply` is malformed is `PARSE_FAILED`.
 */
export type IngestRefusal = WebhookRefusal | 'PARSE_FAILED' | 'CONNECTOR_GRANTED_TRUST' | 'POLL_FAILED' | 'BAD_SOURCE';
/** An update as `ingest*` returns it: `instance` is always there, stamped with the connector instance that received it. */
export type IngestedUpdate = ParsedUpdate & {
    readonly instance: string;
};
export type IngestResult = {
    readonly ok: true;
    readonly updates: IngestedUpdate[];
} | {
    readonly ok: false;
    readonly code: IngestRefusal;
    readonly detail?: string;
};
export interface IngestOptions {
    readonly context: ParseContext;
    readonly tracer?: ConnectorTracer;
    readonly maxBytes?: number;
    /** Masks the `senderLabel` of an `inbound` update (default `maskKnownSecrets`; a VX app passes vx-public's). */
    readonly redactor?: Redactor;
}
export declare function refuse(connector: Connector, code: IngestRefusal, tracer: ConnectorTracer | undefined, detail?: string): IngestResult;
/** Messages one receipt may name. */
export declare const MAX_RECEIPT_REFS = 500;
/** The verified body parsed and every update forced to the untrusted state; `source` only with `via: 'host'` (the door). Package-internal. */
export declare function parseVerified(connector: Connector, body: unknown, via: VerifiedVia, options: IngestOptions, source?: string): IngestResult;
/**
 * A webhook call, verified before any read: size, then `verifyWebhook` (raw bytes), and only after a positive verdict the body is
 * decoded (`Connector.decodeBody`, else JSON) and parsed. A decoder that throws or answers `undefined` is `NOT_JSON`.
 */
export declare function ingestWebhook(connector: Connector, request: WebhookRequest, options: IngestOptions): IngestResult;
/**
 * The poll of a connector that polls (Telegram `getUpdates`): the body comes from the connector's OWN authenticated
 * fetch (`Connector.poll`, over TLS with the bot token), never from a value the caller hands in, so an outsider's
 * body cannot be branded `poll`. A connector without `poll` is `NOT_SUPPORTED`; one whose `poll` throws, `POLL_FAILED`
 * with the failure's own code as `detail` (sanitised to a code shape, so a host can show « webhook set » or « token
 * refused » next to the channel instead of a bare « poll failed »).
 */
export declare function ingestPolled(connector: Connector, options: IngestOptions): Promise<IngestResult>;
/** What the host resolved for the sender (its own identity tables): the only way trust and assurance enter an input. */
export interface SenderIdentity {
    readonly participantId?: string;
    readonly assurance: Assurance;
    readonly trust: Trust;
}
/** The input with the host's identity: `participantId`, `assurance`, `trust`. Everything else unchanged. */
export declare function withIdentity(event: InboundEvent, identity: SenderIdentity): InboundEvent;
