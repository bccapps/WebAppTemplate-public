/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ChannelTarget, Connector, ConnectorTracer, DeleteRequest, DeliveryResult, EditRequest, ExecuteOutcome, ExecuteRequest, FilePort, HttpClient, ParseContext, ParsedUpdate, PressOrigin, Redactor, SeenRequest, UploadFile, VerifiedUpdate, WebhookRequest, WebhookVerdict } from '../../core/cjs/index.js';
import type { InteractionNotices } from './answers.js';
import type { AttachmentFetch, FetchAttachmentOptions } from './files.js';
import type { GatewaySocketFactory } from './gatewayConnection.js';
import type { ServerChange } from './gatewayIntents.js';
import type { VoiceAdapterCreator, VoicePresence } from './voice.js';
import type { GatewayBatch } from './messages.js';
import type { PollHealth } from './poller.js';
import { DiscordServers } from './servers.js';
/** The headers Discord signs a request with: the signature (hex Ed25519) and the timestamp it was made at. */
export declare const SIGNATURE_HEADER = "x-signature-ed25519";
export declare const TIMESTAMP_HEADER = "x-signature-timestamp";
/** Messages waiting for one application: beyond, a delivery is refused (`QUEUE_FULL`, transient) rather than queued for ever. */
export declare const MAX_QUEUED_PER_APPLICATION = 20;
/** Discord mandates no window; a signed request more than 5 minutes off the host's clock is a replay (the same as Slack). */
export declare const REPLAY_WINDOW_MS = 300000;
/** The Gateway connection of a connector that polls. ONE process at a time may hold it for a bot (the host's lease). */
export interface DiscordGatewayOptions {
    /** Where to resume: `gatewayPosition()` of an earlier connector, stored by the host; absent or unreadable = a new session. */
    readonly position?: string | null;
    /** How long one poll waits for an event (ms, default 20 s). */
    readonly pollWaitMs?: number;
    /** The socket (default: Node's `WebSocket`); a test gives its own. */
    readonly socket?: GatewaySocketFactory;
    /** The jitter of the first heartbeat (default `Math.random`). */
    readonly random?: () => number;
    readonly tracer?: ConnectorTracer;
    /**
     * Given: SALONS. What people write in the servers the bot is in is read too (`reply.address` = the channel), any server and any author: the host decides
     * which channel counts and who may speak there. `onChange` hints that a server or a channel changed (told as it arrives, perhaps lost with a session:
     * the host also looks by itself). Must not throw. Absent: direct messages only, and nothing said in a server is even asked for.
     * `onVoice`: who is in the voice channels of those servers too (`voice.ts`), and `voiceAdapter`; absent, no voice state is asked for. Must not throw.
     */
    readonly servers?: {
        readonly onChange?: (change: ServerChange) => void;
        readonly onVoice?: (presence: VoicePresence) => void;
    };
}
export interface DiscordConnectorOptions {
    /** The bot token: sent in the `Authorization: Bot …` header only, kept private, never returned. */
    readonly token: string;
    /** The application's public key (General Information, 64 hex characters): verifies every webhook; kept private, never returned. Absent (a bot that only uses the Gateway): every webhook is refused. */
    readonly publicKey?: string;
    /** Opens the Gateway connection `poll` drains. Absent: the connector sends (and reads webhooks) only, `poll` fails `GATEWAY_OFF`. */
    readonly gateway?: DiscordGatewayOptions;
    /** The host's door to the bytes of a plan's attachments. Without it a plan's files are skipped (`ATTACHMENTS_SKIPPED`). */
    readonly files?: FilePort;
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
    /** The servers the bot is in and their channels. Never throws. */
    readonly servers: DiscordServers;
    constructor(options: DiscordConnectorOptions);
    /** The next events of the Gateway, waiting for one up to `pollWaitMs`: called by `ingestPolled` only. */
    poll(): Promise<GatewayBatch>;
    /** Poll state for a settings page: failures in a row, the fixed word of the last, the wait before the next poll. */
    pollHealth(): PollHealth;
    /**
     * Where another process may resume once the host is done with the first `handled` updates of the last batch (a batch has one update per event, in order;
     * default: all of them). To store after EACH update handled: an update is then replayed only when its handling was cut. Opaque, not a secret; still
     * answers after `closeGateway`.
     */
    gatewayPosition(handled?: number): string | null;
    /** Whether what people write in the salons arrives with its text (« Message Content Intent »); null when they are not read, or before a session. */
    readsContent(): boolean | null;
    /** What a voice library (@discordjs/voice) joins a channel of `server` with; null without a line that reads voice (`servers.onVoice`), or for a bad id. */
    voiceAdapter(server: string): VoiceAdapterCreator | null;
    /** FINAL: ends the Gateway connection; Discord keeps the session a few minutes for the next one. */
    closeGateway(): void;
    /** The bytes of a file a person sent (`InboundEvent.input.ref`), bounded in size and time. Never throws. */
    fetchAttachment(ref: string, options?: FetchAttachmentOptions): Promise<AttachmentFetch>;
    /** `Connector.typing`: outside the application's queue (a message that waits its turn must not hold it back, nor the reverse). */
    typing(target: ChannelTarget): Promise<DeliveryResult>;
    /** `Connector.markSeen`: outside the queue of the messages, like `typing`. Never throws. */
    markSeen(request: SeenRequest): Promise<DeliveryResult>;
    /** Files the host has in hand (a voice answer), sent in the application's queue. */
    sendFiles(target: ChannelTarget, files: readonly UploadFile[]): Promise<ExecuteOutcome>;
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
