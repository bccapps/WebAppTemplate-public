/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { AddressGuard, Connector, ExecuteOutcome, ExecuteRequest, HttpClient, ParseContext, ParsedUpdate, Redactor, VerifiedUpdate, WebhookRequest, WebhookVerdict } from '../../core/cjs/index.js';
import { ConnectorTracer } from '../../core/cjs/index.js';
import type { VapidKeys } from './vapid.js';
/** The pair, or a function that reads it when a delivery needs it (a host that keeps the private key in its secret store). A failure of the function is `VAPID_STORE_FAILED`. */
export type VapidSource = VapidKeys | (() => VapidKeys | Promise<VapidKeys>);
export type PushUrgency = 'very-low' | 'low' | 'normal' | 'high';
export interface WebPushConnectorOptions {
    /** The app's VAPID key pair. REUSE the pair the existing subscriptions were made with: a new key makes every push service refuse them. */
    readonly vapid: VapidSource;
    /**
     * The VAPID `sub` claim: `mailto:` address or `https:` URL of whoever operates the app (some services reject an invalid one, Apple a
     * reserved domain such as `.invalid`). The default: a `contact` the vapid function returns with the pair wins (`VapidKeys.contact`).
     */
    readonly contact: string;
    /**
     * The key of the `Topic` header and of the notification `tag`, 32 bytes or more: `webPushTopicKey(master)` =
     * `deriveKey(master, HKDF_LABEL_WEBPUSH_TOPIC)`. Both are HMACs of the delivery key under it: the push service sees neither an app
     * id nor anything it could test a guess against, and the service worker gets a tag that is not the raw key.
     */
    readonly topicKey: Uint8Array;
    /** The notification title when the plan has none (the app's name). */
    readonly defaultTitle: string;
    /** Compte du canal for the registry (default `default`); spaces the HTTP calls, never a secret. */
    readonly instance?: string;
    /**
     * The surface profile the host projects with (`ProfileRef.shipped.id`). Default `webpush`, the shipped profile: plain markup, rich-card
     * blocks (the title, body and link are read from `summary` / `card` blocks), no button, no file. A profile whose markup is not
     * `plain` is refused at delivery.
     */
    readonly profile?: string;
    /** The app's origin (`https://app.example.org`, `https` only): an absolute link of the plan is kept only when it is on it. Paths (`/x`) are always kept. */
    readonly appOrigin?: string;
    /** DEVELOPMENT ONLY: accept `http://localhost[:port]` or `http://127.0.0.1[:port]` as `appOrigin` (a dev server). Any other `http` origin stays refused. Default false. */
    readonly allowLocalDevOrigin?: boolean;
    /** Push hosts in addition to `DEFAULT_PUSH_HOSTS` (`host.example` or `*.example`). */
    readonly pushHosts?: readonly string[];
    /** Drop the host allow-list (a self-hosted push service); the net guard still refuses private addresses. Default false. */
    readonly allowAnyPublicPushHost?: boolean;
    /** How long a push service keeps an undelivered message, seconds (default 86 400, at most 4 weeks; 0 = deliver now or drop). */
    readonly ttlSeconds?: number;
    /** `Urgency` header (default `normal`). */
    readonly urgency?: PushUrgency;
    /** Hard deadline of one call, ms (default 10 000, at most 60 000). */
    readonly timeoutMs?: number;
    /** Plaintext is padded up to a multiple of this many bytes, to hide its length (default 128, 1 = none). */
    readonly padBlock?: number;
    /** Applied to every string of the notification (default `maskKnownSecrets`). */
    readonly redactor?: Redactor;
    readonly tracer?: ConnectorTracer;
    /** Host clock, ms (default `Date.now`). */
    readonly now?: () => number;
}
/** What only a test may change: the resolver and ranges, the client itself, the https / default-port rule of the endpoint. */
interface TestSeam {
    readonly guard?: AddressGuard;
    readonly client?: HttpClient;
    readonly relaxedEndpoint?: boolean;
}
/** TESTS ONLY. Not exported by `index.ts` and not an option: a production host cannot replace the resolver, the client or the endpoint rule. */
export declare function webPushConnectorForTests(options: WebPushConnectorOptions, seam: TestSeam): WebPushConnector;
export declare class WebPushConnector implements Connector {
    #private;
    readonly channel = "webpush";
    readonly profile: string;
    readonly instance: string;
    constructor(options: WebPushConnectorOptions);
    /** A push channel receives nothing: every call is refused (`NOT_SUPPORTED`), before any read. */
    verifyWebhook(_request: WebhookRequest): WebhookVerdict;
    /** No inbound: an update (only reachable through a forged call to `parseUpdate`) yields no event. */
    parseUpdate(update: VerifiedUpdate, _context: ParseContext): ParsedUpdate[];
    /** Never throws. `sent` carries the delivery key (no channel message exists to name). Traces carry codes and the service family, never the endpoint or a key. */
    execute(request: ExecuteRequest): Promise<ExecuteOutcome>;
}
export {};
