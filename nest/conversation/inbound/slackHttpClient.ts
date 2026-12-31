/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import type { HttpClient } from '../core/connectors/core/cjs';
import { FILE_HOSTS } from '../core/connectors/slack/cjs';
import { channelHttpClient, type ChannelHttpOptions } from './channelHttpClient';

/** The host Slack's Web API is called on (the connector's `API_BASE`). The connector also downloads the audio people send from Slack's own file host (`FILE_HOSTS`). */
export const SLACK_API_HOST = 'slack.com';
/** About one message per second and conversation (Slack's guidance): the spacing of one `sourceId` (`slack:<team>:<lane>`). */
export const SLACK_SPACING_MS = 1_100;

export type SlackHttpOptions = ChannelHttpOptions;

/**
 * The `HttpClient` of the Slack connectors (lot C9.2, RB3 b): `https://slack.com` and Slack's file host only, the framework's network guard, spaced and retried by `throttledFetch`
 * (`channelHttpClient`): a NON-idempotent call (`chat.postMessage`, `chat.postEphemeral`) is never retried, an idempotent one (`chat.update`, `chat.delete`)
 * at most once on a 429 / 5xx. The token is in the `Authorization` header the connector builds: never in the URL, never logged. Never throws.
 */
export function slackHttpClient(options: SlackHttpOptions = {}): HttpClient {
  return channelHttpClient({ host: SLACK_API_HOST, spacingMs: SLACK_SPACING_MS }, { ...options, hosts: options.hosts === undefined ? [SLACK_API_HOST, ...FILE_HOSTS] : options.hosts });
}
