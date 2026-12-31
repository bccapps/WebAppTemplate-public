/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import type { HttpClient } from '../core/connectors/core/cjs';
import { FILE_HOSTS } from '../core/connectors/whatsapp/cjs';
import { channelHttpClient, type ChannelHttpOptions } from './channelHttpClient';

/** The host WhatsApp's Cloud API is called on (the connector's `API_HOST`, `https://graph.facebook.com`). The connector also downloads the voice messages people send from Meta's media host (`FILE_HOSTS`). */
export const WHATSAPP_API_HOST = 'graph.facebook.com';
/**
 * The spacing of one `sourceId` (`whatsapp:<number id>:<lane>`, lanes `send`, `answer` and `files`): five calls a second at most, far under the Cloud API's default
 * throughput (80 messages a second per number) and Meta's pair rate limit; a 429 is the connector's `rateLimited` (the core relaunches it).
 */
export const WHATSAPP_SPACING_MS = 200;

export type WhatsAppHttpOptions = ChannelHttpOptions;

/**
 * The `HttpClient` of the WhatsApp connectors (lot C9.5): `https://graph.facebook.com` and Meta's media host only (another host, plain http, an explicit port or credentials in the
 * URL: `INVALID_URL`, nothing sent), the framework's network guard (a name resolving to a private address: `ADDRESS_REFUSED`), spaced by `throttledFetch`
 * (`channelHttpClient`): `POST /messages` is NOT idempotent and is never retried. The access token is in the `Authorization` header the connector builds, never
 * in the URL; nothing of the URL, a header or a body is logged. Never throws.
 */
export function whatsappHttpClient(options: WhatsAppHttpOptions = {}): HttpClient {
  return channelHttpClient({ host: WHATSAPP_API_HOST, spacingMs: WHATSAPP_SPACING_MS }, { ...options, hosts: options.hosts === undefined ? [WHATSAPP_API_HOST, ...FILE_HOSTS] : options.hosts });
}
