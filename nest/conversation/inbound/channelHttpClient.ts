/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { defaultAddressGuard, guardedHttpClient, httpFailure, isRetryableRequest, safeHttpClient, type AddressGuard, type HttpClient, type HttpRequest, type HttpResponse } from '../core/connectors/core/cjs';
import { FILE_HOSTS } from '../core/connectors/discord/cjs';
import { throttledFetchJson } from '../../common/utils/throttledFetch';

export interface ChannelHttpOptions {
  /** The client the calls go through (default: the framework's `guardedHttpClient`: https, public addresses only, no redirect). */
  client?: HttpClient;
  /** The address guard of the default client (specs: a loopback guard). */
  guard?: AddressGuard;
  /** The hosts a call may name (default: the channel's API host alone); `null` = any (conformance specs only). */
  hosts?: readonly string[] | null;
  spacingMs?: number;
}

/** What a channel fixes: the only host its API is called on, the default spacing of one `sourceId`. */
export interface ChannelHttpDefaults {
  host: string;
  spacingMs: number;
}

function hostAllowed(url: string, hosts: readonly string[] | null): boolean {
  if (hosts === null) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && parsed.port === '' && parsed.username === '' && parsed.password === '' && hosts.includes(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * The `HttpClient` of a webhook channel's connectors (lots C9.2 Slack, C9.3 Discord, RB3 b): every call (1) names the channel's API host over https
 * (another host, a non-https URL, an explicit port or credentials in the URL: `INVALID_URL`, nothing sent), (2) goes through the framework's NETWORK GUARD
 * (`guardedHttpClient`: the resolved address must be public, redirects refused), (3) is spaced and retried by `throttledFetch` (the template rule for
 * third-party APIs) under its `sourceId`: a NON-idempotent call is never retried (`maxRetries: 0`), an idempotent one at most once on a 429 / 5xx. The
 * connector builds the URL and the headers: `throttledFetch` logs the `sourceId` and the status only, never the URL (Discord's interaction token rides in
 * its follow-up URL), a header (the bot token) or a body. Never throws.
 */
export function channelHttpClient(defaults: ChannelHttpDefaults, options: ChannelHttpOptions = {}): HttpClient {
  const client = safeHttpClient(options.client ?? guardedHttpClient(options.guard ?? defaultAddressGuard(false)));
  const hosts = options.hosts === undefined ? [defaults.host] : options.hosts;
  const spacingMs = options.spacingMs ?? defaults.spacingMs;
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

/** The host Discord's API is called on (the connector's `API_BASE`, `https://discord.com/api/v10`). The connector also downloads the files people send from Discord's own file hosts (`FILE_HOSTS`), without its token. */
export const DISCORD_API_HOST = 'discord.com';
/**
 * The spacing of one `sourceId` (`discord:<application>:<lane>`, lanes `send`, `typing`, `seen`, `answer`, `gateway`, `file` and `servers`): 4 calls a second at most, well under Discord's global 50 a
 * second and its 5 messages per 5 s and channel for a three-chunk message; a 429 is the connector's `rateLimited` (the core relaunches it).
 */
export const DISCORD_SPACING_MS = 250;

/** The `HttpClient` of the Discord connectors (lot C9.3): `https://discord.com` and Discord's file hosts only, the network guard, spaced by `throttledFetch`. */
export function discordHttpClient(options: ChannelHttpOptions = {}): HttpClient {
  return channelHttpClient({ host: DISCORD_API_HOST, spacingMs: DISCORD_SPACING_MS }, { ...options, hosts: options.hosts === undefined ? [DISCORD_API_HOST, ...FILE_HOSTS] : options.hosts });
}
