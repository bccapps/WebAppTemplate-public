/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The browser side of Web Push, as pure functions on what the browser gives: the VAPID key as bytes, the subscription as the route's body, whether and why push is not usable.

import type { WebPushSubscribeBody } from '../types/notifyTypes';

/** The application server key the browser wants (`applicationServerKey`): the VAPID public key (base64url) as bytes. Throws on anything that is not base64url. */
export function urlBase64ToUint8Array(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('not base64url');
  const padded = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=');
  const raw = atob(padded);
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

/** The route's body for a browser subscription (`PushSubscription.toJSON()`), or null when it lacks the endpoint or a key. */
export function subscriptionBodyOf(json: { endpoint?: string | null; keys?: Record<string, string> | null }, userAgent?: string): WebPushSubscribeBody | null {
  const endpoint = json.endpoint;
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;
  if (typeof endpoint !== 'string' || endpoint === '' || typeof p256dh !== 'string' || typeof auth !== 'string') return null;
  return { endpoint, keys: { p256dh, auth }, ...(userAgent ? { userAgent: userAgent.slice(0, 256) } : {}) };
}

export type PushSupport = 'supported' | 'unsupported' | 'denied';

/** Whether this browser can do Web Push, and whether the person already refused the permission (the app can then only say how to undo it). */
export function pushSupportOf(env: { serviceWorker: boolean; pushManager: boolean; notification: boolean; permission?: string }): PushSupport {
  if (!env.serviceWorker || !env.pushManager || !env.notification) return 'unsupported';
  return env.permission === 'denied' ? 'denied' : 'supported';
}

/** What the Web Push panel shows. */
export type WebPushUiState = { kind: 'loading' } | { kind: 'unavailable' } | { kind: 'unsupported' } | { kind: 'denied' } | { kind: 'off' } | { kind: 'on' };

export function webPushStateOf(input: { loaded: boolean; available: boolean; support: PushSupport; subscribed: boolean }): WebPushUiState {
  if (!input.loaded) return { kind: 'loading' };
  if (!input.available) return { kind: 'unavailable' };
  if (input.support === 'unsupported') return { kind: 'unsupported' };
  if (input.subscribed) return { kind: 'on' };
  return input.support === 'denied' ? { kind: 'denied' } : { kind: 'off' };
}
