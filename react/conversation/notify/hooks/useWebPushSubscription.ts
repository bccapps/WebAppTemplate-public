/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { useCallback, useEffect, useState } from 'react';
import { conversationNotifyApi } from '../services/notifyApi';
import { pushSupportOf, subscriptionBodyOf, urlBase64ToUint8Array, webPushStateOf, type WebPushUiState } from '../pure/pushSubscription';
import type { ConversationWebPushDto, NotifyApiError, NotifyErrorCode } from '../types/notifyTypes';

const codeOf = (error: unknown): NotifyErrorCode => (error as NotifyApiError | null)?.code ?? 'UNKNOWN';

function browserSupport(): ReturnType<typeof pushSupportOf> {
  if (typeof window === 'undefined') return 'unsupported';
  return pushSupportOf({ serviceWorker: 'serviceWorker' in navigator, pushManager: 'PushManager' in window, notification: 'Notification' in window, permission: 'Notification' in window ? Notification.permission : undefined });
}

/** The browser's subscription of THIS device, if any (the app's service worker must be registered: the module registers none). */
async function currentSubscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.ready;
  return registration.pushManager.getSubscription();
}

export interface WebPushSubscriptionState {
  state: WebPushUiState;
  busy: boolean;
  error: NotifyErrorCode | null;
  enable: () => Promise<void>;
  disable: () => Promise<void>;
}

/**
 * This browser's Web Push subscription: whether the channel is available (the server has a VAPID pair), the permission, and `enable` (ask the permission, subscribe with the
 * server's VAPID public key, send the subscription) / `disable` (remove it on the server, then unsubscribe the browser). Needs the app's service worker.
 */
export function useWebPushSubscription(): WebPushSubscriptionState {
  const [server, setServer] = useState<ConversationWebPushDto | null>(null);
  const [subscribed, setSubscribed] = useState(false);
  const [support, setSupport] = useState(browserSupport);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<NotifyErrorCode | null>(null);

  const refresh = useCallback(async () => {
    const dto = await conversationNotifyApi.webpush();
    setServer(dto);
    const sub = browserSupport() === 'unsupported' ? null : await currentSubscription().catch(() => null);
    setSubscribed(sub !== null && dto.subscriptions > 0);
    setSupport(browserSupport());
  }, []);

  useEffect(() => {
    refresh().catch((failure) => setError(codeOf(failure)));
  }, [refresh]);

  const enable = useCallback(async () => {
    if (server?.publicKey == null) return;
    setBusy(true);
    setError(null);
    try {
      if ((await Notification.requestPermission()) !== 'granted') throw Object.assign(new Error('permission'), { code: 'PERMISSION_DENIED' });
      const registration = await navigator.serviceWorker.ready;
      const sub = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(server.publicKey) as BufferSource }).catch(() => {
        throw Object.assign(new Error('subscribe'), { code: 'SUBSCRIBE_FAILED' });
      });
      const body = subscriptionBodyOf(sub.toJSON() as { endpoint?: string; keys?: Record<string, string> }, navigator.userAgent);
      if (body === null) throw Object.assign(new Error('subscription'), { code: 'SUBSCRIBE_FAILED' });
      await conversationNotifyApi.subscribe(body);
      await refresh();
    } catch (failure) {
      setError(codeOf(failure));
    } finally {
      setBusy(false);
    }
  }, [refresh, server]);

  const disable = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const sub = await currentSubscription();
      if (sub !== null) {
        await conversationNotifyApi.unsubscribe(sub.endpoint);
        await sub.unsubscribe();
      }
      await refresh();
    } catch (failure) {
      setError(codeOf(failure));
    } finally {
      setBusy(false);
    }
  }, [refresh]);

  return { state: webPushStateOf({ loaded: server !== null || error !== null, available: server?.available === true, support, subscribed }), busy, error, enable, disable };
}
