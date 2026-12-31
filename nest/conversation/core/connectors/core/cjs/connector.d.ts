/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { AttachmentFetch, FetchAttachmentOptions } from './download.js';
import type { InboundMeta } from './inboundMeta.js';
import type { PressOrigin } from './secret.js';
import type { DeliveryResult, InboundEvent, RenderButton, RenderPlan } from './types.js';
import type { VerifiedUpdate, WebhookRequest, WebhookVerdict } from './webhook.js';
/**
 * Where a plan goes on the channel: a chat id, an e-mail address, a channel id. PERSONAL DATA: resolved by the host
 * from the `DeliverRequest.recipient`, never logged, never given to the core.
 */
export interface ChannelTarget {
    readonly address: string;
    /** A thread or topic within the address (Slack `thread_ts`, e-mail `In-Reply-To`); absent = none. */
    readonly thread?: string;
    /**
     * The message arrives without a sound nor a pop-up where the channel has such a thing (Telegram, Discord, Matrix); the others send it as usual. A person already told
     * elsewhere, for whom this copy only keeps the conversation whole.
     */
    readonly silent?: true;
}
/** One button of the plan and its signed payload (`ButtonCodec.encode`): the connector sends `data` as the button's value. */
export interface SignedButton {
    readonly button: RenderButton;
    readonly data: string;
}
/** What `execute` sends. `buttons` follows `plan.buttons`, in order, one payload each. */
export interface ExecuteRequest {
    readonly target: ChannelTarget;
    /** The delivery key of the core (`DeliverRequest.key`): a correlation id, safe to trace. */
    readonly key: string;
    /**
     * The conversation the delivery belongs to, as the host names it (`DeliveryTarget.conversationId`): a correlation id
     * (`^[A-Za-z0-9_.:-]{1,128}$` by convention, no personal data), absent when the host names none. A channel that has no
     * thread of its own (the signed webhook) puts it in what it sends; `ChannelTarget.thread` stays the channel's own thread.
     */
    readonly conversationId?: string;
    readonly plan: RenderPlan;
    readonly buttons: readonly SignedButton[];
}
/** `edit`: the same, replacing the channel messages earlier delivered under the key. */
export interface EditRequest extends ExecuteRequest {
    /** The channel message refs of the earlier delivery (what `ExecuteOutcome.sent` returned then). */
    readonly previous: readonly string[];
}
/** `delete`: removes channel messages. */
export interface DeleteRequest {
    readonly target: ChannelTarget;
    readonly refs: readonly string[];
}
/** The outcome of `execute` / `edit`: the contract's result, and the channel refs of what was sent (for a later edit). */
export interface ExecuteOutcome {
    readonly result: DeliveryResult;
    readonly sent: readonly string[];
}
/** `markSeen`: the person read these messages of the bot on ANOTHER channel. */
export interface SeenRequest {
    readonly target: ChannelTarget;
    /** The channel message refs of the delivery (what `ExecuteOutcome.sent` returned). */
    readonly refs: readonly string[];
}
/** What `parseUpdate` may use: the receive time and the host's keyed hash of a raw channel id (`ChannelRefHasher`). */
export interface ParseContext {
    /** Host ms when the update was received (`InboundEvent.t`). */
    readonly t: number;
    /** The KEYED hash of a raw channel user id, for `InboundSender.ref` (contract: never the raw id). */
    refOf(rawId: string): string;
}
/** An `InboundEvent` without its input: what a press carries until the host has resolved its card. */
export type InboundEnvelope = Omit<InboundEvent, 'input'>;
export type { PressOrigin } from './secret.js';
/**
 * The HTTP answer a webhook call gets (`ParsedUpdate.answer`, `httpAnswerOf`): what the host's HTTP layer returns to the
 * channel, before it runs the core (Slack's empty 200, Discord's interaction responses). Written by the connector, never
 * from the channel's data: `ingest*` checks the shape (status 200-599, a text body of 64 KiB at most, a plain media type).
 */
export interface HttpAnswer {
    readonly status: number;
    readonly body?: string;
    readonly contentType?: string;
}
/**
 * One update, parsed. `inbound` is a complete contract input EXCEPT the identity: `sender.participantId` absent,
 * `assurance: 'none'`, `trust: 'untrusted'` (the host completes them, `withIdentity`). It may carry the channel's own
 * facts beside the input (`InboundMeta`: `messageRef`, `replyToRef`, `lang`, `senderLabel`), which the host uses to fill
 * `replyTo` / `replyToCard` / an edit's target and to label a sender; they never reach the core. A `press` keeps its
 * signed payload: `resolvePress` checks the signature before anything is read, then asks the host for the card. `reply`
 * is where an answer to this update would go (a link redeemed by `/start <code>` stores it; on an `ignored` update, where a
 * short notice about the refusal could go: the host words it, Matrix's encrypted-room notice). `ignored.code` has the
 * shape of a delivery code (`^[A-Za-z0-9_.:-]{1,64}$`): it is traced. Any kind may carry `answer`, the HTTP answer the host
 * gives the webhook call (`httpAnswerOf` picks it). `instance` is the connector instance that received the update: `ingest*`
 * stamps it on every update it returns (a connector never sets it, and one it sets is overwritten), so a host that queues
 * updates keeps the bot that received each one, answers through `registry.connector(channel, instance)` and checks a press
 * against that instance's audience (`resolvePress`): a payload signed for bot A is refused by bot B.
 * A `receipt` says the sender READ messages of the bot (`messageRefs`: keyed refs, as a `replyToRef`). Untrusted like the rest:
 * the host resolves who the sender is, and only ever counts messages it sent that very person. It asks for no answer.
 */
export type ParsedUpdate = ({
    readonly type: 'inbound';
    readonly inbound: InboundEvent;
    readonly reply?: ChannelTarget;
    readonly answer?: HttpAnswer;
    readonly instance?: string;
} & InboundMeta) | {
    readonly type: 'press';
    readonly envelope: InboundEnvelope;
    readonly data: string;
    readonly origin: PressOrigin;
    readonly reply?: ChannelTarget;
    readonly answer?: HttpAnswer;
    readonly instance?: string;
} | {
    readonly type: 'receipt';
    readonly envelope: InboundEnvelope;
    readonly messageRefs: readonly string[];
    readonly answer?: HttpAnswer;
    readonly instance?: string;
} | {
    readonly type: 'ignored';
    readonly code: string;
    readonly updateRef?: string;
    readonly reply?: ChannelTarget;
    readonly answer?: HttpAnswer;
    readonly instance?: string;
}
/** The channel's own handshake (Slack `url_verification`, Discord `PING`, WhatsApp `GET` verification): the host answers the webhook with `response` (status 200) unless `answer` says otherwise. */
 | {
    readonly type: 'handshake';
    readonly response: string;
    readonly contentType: string;
    readonly answer?: HttpAnswer;
    readonly instance?: string;
};
/**
 * A channel connector. `verifyWebhook` sees the raw bytes and headers only and decides in constant time; `parseUpdate`
 * only ever receives a `VerifiedUpdate` (built by `ingestWebhook` / `ingestPolled` after the verdict) and MUST check
 * `isVerified(update)` first (a TypeScript type is no run-time proof; `assertParseRefusesUnverified` of the testing
 * module checks it); `execute`, `edit` and `delete` never throw (a failure is a `DeliveryResult` with a `failure`
 * class and a code).
 */
export interface Connector {
    /** Channel kind: `InboundEvent.channel` and `DeliverRequest.channel` (`telegram`). */
    readonly channel: string;
    /** Surface profile the host projects with for this connector (`util project`, `ProfileRef.shipped.id`). */
    readonly profile: string;
    /** The channel account this instance speaks as (a bot's public id): the audience of its signed buttons. Never a token. */
    readonly instance: string;
    /**
     * Set by a connector that rests on an unofficial channel access (Signal through `signal-cli`, plan §6, Q3): the
     * registry refuses it unless the host names its channel in `allowExperimental` (never enabled by default, RB3 f).
     */
    readonly experimental?: true;
    verifyWebhook(request: WebhookRequest): WebhookVerdict;
    /**
     * Reads the body of a webhook call that `verifyWebhook` accepted, in place of the default (UTF-8, then `JSON.parse`):
     * Slack's form-encoded interactivity and slash commands, WhatsApp's `GET` handshake. It only ever sees bytes the
     * connector itself verified (`ingestWebhook` calls it after a positive verdict, never before), and `request.endpoint` /
     * `request.query` as the host declared them. A throw is `NOT_JSON`; what it returns is the body `parseUpdate` receives.
     */
    decodeBody?(rawBody: Uint8Array, request: WebhookRequest): unknown;
    /**
     * `true` = this connector accepts bodies from a transport the HOST already authenticated (A2A API key, AgentHub's opened
     * federation envelope), through a `PreAuthenticatedDoor` only (`preauth.ts`); its `parseUpdate` then sees `via: 'host'` and
     * `source`. Absent = the door refuses it (`NOT_SUPPORTED`). A connector opts in only when it has a reason: nothing else
     * reaches `parseUpdate` without a signature check.
     */
    readonly acceptsPreAuthenticated?: true;
    /**
     * Only for a connector that polls (Telegram `getUpdates`): fetches the next batch over the connector's OWN
     * authenticated channel (HTTPS with its token, through the injected `HttpClient`) and returns the decoded JSON body,
     * or throws. The offset it advances is channel state the connector keeps. `ingestPolled(connector)` calls it, so a
     * body an outsider sent can never be branded as polled. Never trace the URL, the token or the body.
     */
    poll?(): Promise<unknown>;
    parseUpdate(update: VerifiedUpdate, context: ParseContext): ParsedUpdate[];
    execute(request: ExecuteRequest): Promise<ExecuteOutcome>;
    /**
     * Only for a channel that wants the press of a button answered quickly (Telegram `answerCallbackQuery`; Slack and
     * Discord interactions: 3 s): says « received » to the channel, with an optional short notice. Takes the `PressOrigin`
     * of the `press` update (the channel's own handle: `callbackQueryId`, `interactionId`…). MUST settle within a bounded
     * time of its own (an HTTP deadline well under 3 s for those two) and never throws (a failure is a `DeliveryResult`);
     * the host calls it through `acknowledgePress`, which also enforces the deadline. A channel with no such need omits it.
     */
    acknowledge?(origin: PressOrigin, text?: string): Promise<DeliveryResult>;
    /**
     * Only for a channel that shows « … is typing »: shows it once in the conversation, for a few seconds (Telegram 5, Discord 10) or until
     * the next message there. The host says it again before it fades, while an answer is being prepared. Best effort: never retried,
     * never in the queue of the messages, bounded by a short deadline of its own, never throws.
     */
    typing?(target: ChannelTarget): Promise<DeliveryResult>;
    /**
     * Only for a channel where a bot can react to its own message without notifying anyone: shows on messages it sent that the person
     * read them elsewhere (`SEEN_EMOJI`, seen.ts). NEVER edits nor deletes: the conversation stays whole on every channel. Best effort,
     * like `typing`: outside the queue of the messages, bounded, never throws. Marking twice changes nothing.
     */
    markSeen?(request: SeenRequest): Promise<DeliveryResult>;
    /**
     * Only for a connector whose updates may carry an `attachment`: the bytes of the file an update named (`input.ref`), read from the
     * channel when the host wants them. A voice message is an `attachment` whose `mime` is `audio/…`. Bounded in size and time, never throws.
     */
    fetchAttachment?(ref: string, options?: FetchAttachmentOptions): Promise<AttachmentFetch>;
    /**
     * Replaces earlier messages. A connector WITHOUT it cannot edit: the registry answers an `edit: true` delivery with
     * `failed/permanent/EDIT_UNSUPPORTED` and never calls `execute` for it; the host sends a changed state as a NEW
     * delivery under a new key.
     */
    edit?(request: EditRequest): Promise<ExecuteOutcome>;
    delete?(request: DeleteRequest): Promise<DeliveryResult>;
}
