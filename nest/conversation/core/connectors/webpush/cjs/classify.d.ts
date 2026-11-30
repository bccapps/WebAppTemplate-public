import type { DeliveryResult, HttpResponse } from '../../core/cjs/index.js';
/**
 * | answer | result |
 * |---|---|
 * | 2xx (201 Created, 202 Accepted) | `sent` |
 * | 404, 410 | `failed` / `permanent` / `SUBSCRIPTION_GONE`: the browser unsubscribed or cleared its data; the host deletes the subscription |
 * | 413 | `failed` / `permanent` / `PAYLOAD_TOO_LARGE` |
 * | 401, 403 | `failed` / `unauthorized` / `VAPID_REJECTED`: the push service refused OUR identity (expired or malformed token, a key other than the one the browser subscribed with); not a reason to delete the subscription |
 * | 429 | `failed` / `rateLimited` / `HTTP_429`, `retryAfterMs` from `Retry-After` |
 * | 408, 5xx, no answer | `failed` / `transient` (`retryAfterMs` from `Retry-After`) |
 * | a redirect, the net guard, a bad URL | `failed` / `permanent` (the client's code) |
 * | any other 4xx | `failed` / `permanent` / `HTTP_<status>` |
 */
export declare function classifyPush(response: HttpResponse, nowMs: number): DeliveryResult;
