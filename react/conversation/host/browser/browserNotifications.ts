/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The browser side of the host (lot CX0): the live permission, the « do not offer again » choice (localStorage, every access guarded), the native
// notification of a notice, and dropping this browser's Web Push subscription. The permission is asked from a click only.

import { useSyncExternalStore } from 'react';
import { conversationNotifyApi } from '../../notify/services/notifyApi';
import type { BrowserPermission, NoticeSurface } from '../pure/inappDisplay';

export const PROMPT_DISMISSED_STORAGE_KEY = 'vx.conversation.browserPromptDismissed';

export function readBrowserPermission(): BrowserPermission {
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
}

function readDismissed(): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(PROMPT_DISMISSED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

let dismissed = readDismissed();
let version = 0;
const listeners = new Set<() => void>();

function emit(): void {
  version += 1;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Asks the browser (from a click handler only); `unsupported` without the API. */
export async function requestBrowserPermission(): Promise<BrowserPermission> {
  if (typeof Notification === 'undefined') return 'unsupported';
  try {
    await Notification.requestPermission();
  } catch {
    // An old browser may throw on the promise form: read back below.
  }
  emit();
  return readBrowserPermission();
}

export function dismissBrowserPrompt(): void {
  dismissed = true;
  try {
    window.localStorage.setItem(PROMPT_DISMISSED_STORAGE_KEY, '1');
  } catch {
    // Storage unavailable: the choice lasts until the page is reloaded.
  }
  emit();
}

/** The permission and the « do not offer again » choice, re-rendered when either changes (from this tab). */
export function useBrowserPermissionState(): { permission: BrowserPermission; dismissed: boolean } {
  useSyncExternalStore(subscribe, () => version, () => version);
  return { permission: readBrowserPermission(), dismissed };
}

/** The real surface of `displayNotice`: a service-worker notification when one is registered, else `new Notification`. */
export function browserSurface(showToast: () => void): NoticeSurface {
  return {
    permission: readBrowserPermission,
    showToast,
    showNative: async ({ title, body, tag, url }) => {
      try {
        const registration = typeof navigator !== 'undefined' && 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
        if (registration) {
          await registration.showNotification(title, { body, tag, data: { url } });
          return true;
        }
        if (typeof Notification === 'undefined') return false;
        const notification = new Notification(title, { body, tag });
        notification.onclick = () => {
          window.focus();
          notification.close();
        };
        return true;
      } catch {
        return false;
      }
    },
  };
}

/** Drops this browser's Web Push subscription (at its push service, then on the server); never throws. */
export async function disableThisBrowserPush(): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration().catch(() => undefined);
  const subscription = await registration?.pushManager.getSubscription().catch(() => null);
  if (!subscription) return;
  const endpoint = subscription.endpoint;
  await subscription.unsubscribe().catch(() => undefined);
  await conversationNotifyApi.unsubscribe(endpoint).catch(() => undefined);
}
