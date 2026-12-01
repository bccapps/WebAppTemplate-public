/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { defaultAddressGuard, guardedHttpClient, httpFailure, isRetryableRequest, safeHttpClient, type AddressGuard, type HttpClient, type HttpRequest, type HttpResponse } from '../core/connectors/core/cjs';
import { throttledFetchJson } from '../../common/utils/throttledFetch';

/** The only host Slack's Web API is called on (the connector's `API_BASE`). */
export const SLACK_API_HOST = 'slack.com';
/** About one message per second and conversation (Slack's guidance): the spacing of one `sourceId` (`slack:<team>:<lane>`). */
export const SLACK_SPACING_MS = 1_100;

export interface SlackHttpOptions {
  /** The client the calls go through (default: the framework's `guardedHttpClient`: https, public addresses only, no redirect). */
  client?: HttpClient;
  /** The address guard of the default client (specs: a loopback guard). */
  guard?: AddressGuard;
  /** The hosts a call may name (default `[slack.com]`); `null` = any (conformance specs only). */
  hosts?: readonly string[] | null;
  spacingMs?: number;
}

function hostAllowed(url: string, hosts: readonly string[] | null): boolean {
  if (hosts === null) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && parsed.username === '' && parsed.password === '' && hosts.includes(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * The `HttpClient` of the Slack connectors (lot C9.2, RB3 b): every call (1) names `https://slack.com` (another host, a non-https URL or credentials in the URL:
 * `INVALID_URL`, nothing sent), (2) goes through the framework's NETWORK GUARD (`guardedHttpClient`: the resolved address must be public, redirects refused),
 * (3) is spaced and retried by `throttledFetch` (the template rule for third-party APIs) under its `sourceId`: a NON-idempotent call (`chat.postMessage`,
 * `chat.postEphemeral`) is never retried (`maxRetries: 0`), an idempotent one (`chat.update`, `chat.delete`) at most once on a 429 / 5xx. The token is in the
 * `Authorization` header the connector builds: never in the URL, never logged (`throttledFetch` logs the `sourceId` and the status only). Never throws.
 */
export function slackHttpClient(options: SlackHttpOptions = {}): HttpClient {
  const client = safeHttpClient(options.client ?? guardedHttpClient(options.guard ?? defaultAddressGuard(false)));
  const hosts = options.hosts === undefined ? [SLACK_API_HOST] : options.hosts;
  const spacingMs = options.spacingMs ?? SLACK_SPACING_MS;
  return {
    async request(request: HttpRequest): Promise<HttpResponse> {
      if (!hostAllowed(request.url, hosts)) return httpFailure('INVALID_URL');
      let last: HttpResponse = httpFailure('NETWORK');
      await throttledFetchJson<HttpResponse>(request.sourceId, request.url, {
        timeoutMs: (request.timeoutMs ?? 10_000) + 1_000,
        maxRetries: isRetryableRequest(request) ? 1 : 0,
        minIntervalMs: spacingMs,
        maxBackoffMs: 5_000,
        transport: async (_url, signal) => {
          const signals = request.signal === undefined ? signal : AbortSignal.any([signal, request.signal]);
          last = await client.request({ ...request, signal: signals });
          // A transport failure (guard refusal, timeout) is status 0: `throttledFetch` returns it at once, never retried.
          return { status: last.error === undefined ? last.status : 0, body: last, retryAfter: last.headers['retry-after'] ?? null };
        },
      });
      return last;
    },
  };
}
