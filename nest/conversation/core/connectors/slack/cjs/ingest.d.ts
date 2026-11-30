/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { IngestOptions, IngestResult, WebhookRequest } from '../../core/cjs/index.js';
import type { SlackConnector } from './connector.js';
/** The endpoint a request arrived on: declared by the host, never guessed from the request. */
export type SlackRoute = 'events' | 'interactivity' | 'commands';
/** Form routes: the two whose body is `application/x-www-form-urlencoded`. */
export type SlackFormRoute = Exclude<SlackRoute, 'events'>;
export interface SlackIngestOptions extends IngestOptions {
    readonly route: SlackRoute;
}
type Raw = Record<string, unknown>;
/**
 * The JSON object a form body stands for on its route: `interactivity` is the decoded `payload` (and carries no `command`),
 * `commands` the fields of a slash command (and carries no `payload`); null for anything else.
 */
export declare function decodeSlackForm(rawBody: Uint8Array, route: SlackFormRoute): Raw | null;
/** True for the routes of the host's endpoints. */
export declare function isSlackRoute(value: unknown): value is SlackRoute;
/**
 * The body of a verified Slack call on its route (`SlackConnector.decodeBody`): the events route is JSON (the framework's own
 * reading), the two form routes the decoded object of `decodeSlackForm`. Throws when the body is not of the route's shape.
 */
export declare function decodeSlackBody(rawBody: Uint8Array, route: SlackRoute): unknown;
/**
 * A Slack webhook call of the route the host declares, verified before any read. The host answers as soon as this returns (before
 * it runs the core: Slack wants the answer within 3 s): `httpAnswerOf(updates)`, an empty 200 for what the connector parsed, the
 * challenge for a `handshake`. One endpoint per route: a body of another shape than the route's is `NOT_JSON`, whatever Content-Type
 * the request claims.
 */
export declare function ingestSlackWebhook(connector: SlackConnector, request: WebhookRequest, options: SlackIngestOptions): IngestResult;
export {};
