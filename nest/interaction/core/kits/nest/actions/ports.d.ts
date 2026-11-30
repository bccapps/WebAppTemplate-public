/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { DeliverRequest, DeliveryResult, EmbedRequest, EmbedResponse, GateResult, GateVerdict, LogRecord, RenderRequest, Resolution, ReopenOutcome, StoreLoadRequest, StoreSaveRequest, TicketAnswer, TicketOutcome } from '../core/types';
import type { TicketStore } from '../tickets/TicketStore';
/** Where the core's `log` records and the kit's own traces go (ids and numbers only: S8). Default: the Nest logger. */
export interface LogSink {
    write(record: LogRecord, conversationId: string): void;
}
/**
 * A channel connector behind the `Deliver` port. Deliberately minimal: lot N0 freezes the real connector interface.
 * It never throws: a failure is a `DeliveryResult` with `status: 'failed'` and a `failure` class.
 */
export interface DeliveryConnector {
    deliver(request: DeliverRequest): Promise<DeliveryResult>;
}
/** `channel` (the request's `channel`: a connector kind such as `telegram`) to its connector. */
export interface ConnectorRegistry {
    connectorFor(channel: string): DeliveryConnector | undefined;
}
/** `Render` port: a `Text` of the contract to a string in `lang`. */
export interface RenderPort {
    render(request: RenderRequest): Promise<string>;
}
/** `Embed` port. */
export interface EmbedPort {
    embed(request: EmbedRequest): Promise<Omit<EmbedResponse, 'requestId'>>;
}
/** `Store` port requests (`storeSave`, `storeLoad`): the engine of core 0.1.0 never emits them; the kit saves its own snapshots. */
export interface StorePort {
    save(request: StoreSaveRequest): Promise<void>;
    load(request: StoreLoadRequest): Promise<string | undefined>;
}
/** What a handler is told about the conversation it acts on. */
export interface HandlerContext {
    conversationId: string;
}
/** `consumeProof`: the host spent (or failed to spend) the step-up proof tied to the answer's `updateRef`. */
export interface ProofRequest {
    ticketId: string;
    updateRef: string;
    participantId: string;
    until: number;
}
/**
 * The host's gate and delivery handlers for tickets, confirmations and resolved inputs (kits/CONTRACT.md §3.2: « Billets
 * (hôte) », « Confirmations (hôte) », « Entrée (hôte) »). All optional. A handler that throws never escapes the kit:
 * `checkAnswer` becomes a `refuse` (`handler_failed`), `consumeProof` a not-valid proof, `applyAnswer` `uncertain` (the
 * effect may have happened), `dispatchOutcome` `ok: false` (the core retries); the others are traced and dropped. An action
 * with no handler gets no response (traced `conv.kit.unhandled`): the core's own timeouts and retries apply.
 */
export interface HostHandlers {
    resolved?(resolution: Resolution, context: HandlerContext): Promise<void> | void;
    notifyTicket?(ticketId: string, recipients: readonly string[], reason: string, context: HandlerContext): Promise<void> | void;
    checkAnswer?(ticketId: string, updateRef: string, answer: TicketAnswer, context: HandlerContext): Promise<GateVerdict>;
    consumeProof?(request: ProofRequest, context: HandlerContext): Promise<boolean>;
    applyAnswer?(ticketId: string, answer: TicketAnswer, until: number, context: HandlerContext): Promise<GateResult>;
    dispatchOutcome?(outcome: TicketOutcome, attempt: number, context: HandlerContext): Promise<boolean>;
    reopened?(ticketId: string, outcome: ReopenOutcome, context: HandlerContext): Promise<void> | void;
    confirmRemind?(confirmId: string, participantId: string, context: HandlerContext): Promise<void> | void;
    confirmExpired?(confirmId: string, context: HandlerContext): Promise<void> | void;
}
/** Everything the executor calls. Only `tickets` is required. */
export interface HostPorts {
    tickets: TicketStore;
    connectors?: ConnectorRegistry;
    log?: LogSink;
    render?: RenderPort;
    embed?: EmbedPort;
    store?: StorePort;
    handlers?: HostHandlers;
}
/** A plain registry (a `Map` of kind to connector). */
export declare class InMemoryConnectorRegistry implements ConnectorRegistry {
    #private;
    register(channel: string, connector: DeliveryConnector): this;
    connectorFor(channel: string): DeliveryConnector | undefined;
}
