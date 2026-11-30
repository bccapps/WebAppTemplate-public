/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The service worker's half of Web Push: `installConversationPushHandlers(self)` in the app's `sw.ts`. The server encrypts `{ title, body, tag, url? }` (the `tag` is an HMAC of the delivery key:
// a re-send replaces the notification on screen, and the worker never sees an app id); the worker shows it and, on a click, opens the link when it is a path of the app.

/** The slice of a `ServiceWorkerGlobalScope` the handlers use (so the module does not need the `webworker` lib, and a spec can pass a fake). */
export interface PushScope {
  location: { origin: string };
  registration: { showNotification(title: string, options?: { body?: string; tag?: string; data?: unknown }): Promise<void> };
  clients: {
    matchAll(options: { type: 'window'; includeUncontrolled: boolean }): Promise<ReadonlyArray<{ url: string; focus?: () => Promise<unknown>; navigate?: (url: string) => Promise<unknown> }>>;
    openWindow(url: string): Promise<unknown>;
  };
  addEventListener(type: 'push' | 'notificationclick', listener: (event: never) => void): void;
}

interface PushLikeEvent {
  data?: { json(): unknown } | null;
  waitUntil(promise: Promise<unknown>): void;
}

interface ClickLikeEvent {
  notification: { close(): void; data?: unknown };
  waitUntil(promise: Promise<unknown>): void;
}

export interface PushPayload {
  title: string;
  body: string;
  tag: string | undefined;
  url: string | undefined;
}

const TITLE_MAX = 200;
const BODY_MAX = 1000;
const TAG_SHAPE = /^[A-Za-z0-9_-]{1,64}$/;

/** The payload as the worker uses it, or null for anything that is not one (a malformed push shows nothing rather than a broken notification). */
export function pushPayloadOf(raw: unknown): PushPayload | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { title, body, tag, url } = raw as Record<string, unknown>;
  if (typeof title !== 'string' || title === '') return null;
  return {
    title: title.slice(0, TITLE_MAX),
    body: typeof body === 'string' ? body.slice(0, BODY_MAX) : '',
    tag: typeof tag === 'string' && TAG_SHAPE.test(tag) ? tag : undefined,
    url: typeof url === 'string' ? url : undefined,
  };
}

/**
 * The link a click may open: a PATH of the app (`/…`, not `//` before or after normalisation, no backslash) or an absolute URL of the SAME origin whose path does not start with `//`, resolved against the worker's origin; anything else (another origin,
 * `javascript:`, `data:`) is not opened (the server already checks the link, the worker does not trust it).
 */
export function clickTargetOf(url: string | undefined, origin: string): string | null {
  if (url === undefined || url === '' || url.includes('\\')) return null;
  try {
    const target = new URL(url, origin);
    // A path that only NORMALISES to `//host` (`https://app//evil.com`, `/.//evil.com`, `/%2e//evil.com`, `/a/..//evil.com`, a tab inside `//`) would be a protocol-relative link once opened.
    if (target.origin !== origin || url.startsWith('//') || target.pathname.startsWith('//')) return null;
    return `${target.pathname}${target.search}${target.hash}`;
  } catch {
    return null;
  }
}

/** Registers the `push` and `notificationclick` handlers on the worker's scope. `tag` is passed to `showNotification` (a re-send replaces the notification). */
export function installConversationPushHandlers(scope: PushScope): void {
  scope.addEventListener('push', ((event: PushLikeEvent) => {
    let payload: PushPayload | null = null;
    try {
      payload = pushPayloadOf(event.data?.json());
    } catch {
      payload = null;
    }
    if (payload === null) return;
    const target = clickTargetOf(payload.url, scope.location.origin);
    event.waitUntil(scope.registration.showNotification(payload.title, { body: payload.body, ...(payload.tag === undefined ? {} : { tag: payload.tag }), data: { url: target } }));
  }) as (event: never) => void);
  scope.addEventListener('notificationclick', ((event: ClickLikeEvent) => {
    event.notification.close();
    const data = event.notification.data as { url?: unknown } | undefined;
    const target = clickTargetOf(typeof data?.url === 'string' ? data.url : undefined, scope.location.origin);
    event.waitUntil(openOrFocus(scope, target ?? '/'));
  }) as (event: never) => void);
}

async function openOrFocus(scope: PushScope, path: string): Promise<unknown> {
  const windows = await scope.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const mine = windows.find((client) => client.url.startsWith(scope.location.origin));
  if (mine?.navigate !== undefined) {
    await mine.navigate(path);
    return mine.focus?.();
  }
  return scope.clients.openWindow(path);
}
