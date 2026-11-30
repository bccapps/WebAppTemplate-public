/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { KeyObject } from 'node:crypto';
import type { Connector, ExecuteOutcome, ExecuteRequest, ParseContext, ParsedUpdate, Redactor, VerifiedUpdate, WebhookRequest, WebhookVerdict } from '../../core/cjs/index.js';
import type { AddressGuard } from '../../core/cjs/index.js';
import { ConnectorTracer } from '../../core/cjs/index.js';
import type { SpeakingAs } from './envelope.js';
import type { AgentPeerDirectory } from './peers.js';
/** What a host may say about the net guard: nothing but the administrator mode (same single choice as the webhook connector). */
export interface AgentGuardOptions {
    readonly allowPrivate?: boolean;
}
export interface AgentConnectorOptions {
    /** This hub's own public peer id (`[A-Za-z0-9._-]{3,64}`): the audience peers sign for and the sender id it signs as. */
    readonly instance: string;
    readonly peers: AgentPeerDirectory;
    /** The Ed25519 private key this hub signs its deliveries with. Absent = the connector only receives (`NO_SIGNING_KEY` on send). Never logged. */
    readonly signingKey?: KeyObject;
    /**
     * The host's keyed-ref function for channel `agent` (`ChannelRefHasher.forChannel('agent')`, the one it gives `parseUpdate`).
     * The `messageId` and `Idempotency-Key` of a delivery are `refOf(outboundMessageRawId(peer, delivery key))`: stable across
     * retries, never the delivery key (`t:<ticket>`) itself, which the host can recompute. Absent = `NO_REF_KEY` on send.
     */
    readonly refOf?: (rawId: string) => string;
    /** Who speaks on our side in what we send (default `{ id: 'hub' }`). */
    readonly agent?: SpeakingAs;
    /**
     * The only net-guard choice there is: `https` only, the system resolver and every blocked range refused at connection
     * time, unless `allowPrivate: true` (private networks, `http`) which then holds for ALL peers of THIS instance: use one
     * instance (and registry) for peers on a private network and another for the public ones, as for the webhook connector.
     */
    readonly guard?: AgentGuardOptions;
    readonly now?: () => number;
    /** Hard deadline of one delivery, ms (default 10 000, at most 60 000). */
    readonly timeoutMs?: number;
    /** Largest body received or sent, bytes (default 64 KiB). */
    readonly maxRequestBytes?: number;
    /** Largest answer kept, bytes (default 16 KiB; the answer is never used). */
    readonly maxResponseBytes?: number;
    /** Longest text received or sent, characters (default 4000, at most 16 000): beyond, refused, never cut. */
    readonly maxTextChars?: number;
    /** How far a signed timestamp may be from the clock, ms (default 5 minutes, at most 15). */
    readonly replayWindowMs?: number;
    /** Applied to every string of what is sent (default `maskKnownSecrets`). */
    readonly redactor?: Redactor;
    readonly tracer?: ConnectorTracer;
}
/** TESTS ONLY. Not exported by `index.ts`: a connector whose guard resolves a test name to a local server. */
export declare function agentConnectorForTests(options: AgentConnectorOptions, guard: AddressGuard): AgentConnector;
export declare class AgentConnector implements Connector {
    #private;
    readonly channel = "agent";
    readonly profile = "webhook";
    readonly instance: string;
    /** Accepts bodies the host authenticated itself (A2A API key, opened federation envelope) through its `PreAuthenticatedDoor`: `parseUpdate` then reads them for a `preAuthenticated` pseudo-peer only. */
    readonly acceptsPreAuthenticated: true;
    constructor(options: AgentConnectorOptions);
    /**
     * Raw bytes and headers only, nothing parsed before the signature: method, size, then the peer's Ed25519 signature over
     * (sender, audience, timestamp, body). An unknown, switched-off or malformed peer is checked against decoy keys (every check
     * is `MAX_PEER_KEYS` verifications) and refused as `BAD_SIGNATURE` whatever the check says (a stranger learns neither which
     * peers exist nor that one is off).
     * Only once the call is authentic is the body read, to check that its own `peer` is the one that signed.
     */
    verifyWebhook(request: WebhookRequest): WebhookVerdict;
    /**
     * One verified message → one `text` input: `trust: untrusted`, `assurance: none`, no participant (the host binds the
     * sender ref to a participant of kind `external`), `updateRef` = `agent:<instance>:<hash of peer and message id>`, sender ref
     * keyed from peer AND agent id. Everything else the contract lets a connector say is absent: no press, no command, no
     * `replyTo*` (the peer's `inReplyTo` only becomes the keyed `replyToRef` the host resolves), no speaker, no `nlu`.
     */
    parseUpdate(update: VerifiedUpdate, context: ParseContext): ParsedUpdate[];
    /** Never throws. `sent` carries the wire id of the message (`refOf(outboundMessageRawId(peer, key))`): `sentMessageRawId(peer, id)` is its raw id for `replyToRef`. */
    execute(request: ExecuteRequest): Promise<ExecuteOutcome>;
}
