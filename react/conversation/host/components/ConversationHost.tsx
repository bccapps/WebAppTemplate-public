/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useInRouterContext, useNavigate } from 'react-router-dom';
import { sessionAuth } from '../../../common/auth/sessionAuth';
import { eventStreamClient } from '../../../common/core/events';
import { i18n } from '../../../common/core/i18n/I18n';
import { toastService } from '../../../common/core/toast/ToastService';
import { useSessionKeys } from '../../../common/hooks/useSessionKeys';
import { ConversationQuestionModal } from '../../components/ConversationQuestionModal';
import { NOTICES_TOPIC } from '../../notify/hooks/useConversationNotices';
import { conversationNotifyApi } from '../../notify/services/notifyApi';
import { TICKETS_TOPIC } from '../../hooks/useConversationTicket';
import { browserSurface, disableThisBrowserPush } from '../browser/browserNotifications';
import { createConversationHostRules, type ConversationHostRules } from '../pure/hostRules';
import { showConversationNotice } from '../pure/showNotice';
import { createWebPushSessionTracker, type SessionUserId } from '../pure/webPushSession';

type Navigate = (path: string) => void;

/** Outside a router (an app that mounts the host above it): a full page load. */
const assignLocation: Navigate = (path) => window.location.assign(path);

/** This browser's Web Push subscription leaves with the person who had it (logout, session end, another account); a reload keeps it. */
function useWebPushSessionGuard(userId: SessionUserId): void {
  const tracker = useRef<ReturnType<typeof createWebPushSessionTracker> | null>(null);
  tracker.current ??= createWebPushSessionTracker(disableThisBrowserPush, userId);
  useEffect(() => void tracker.current?.observe(userId), [userId]);
}

/** The module's two live topics, with the resync of the stream (and its return from the fallback). */
function useHostStream(rules: ConversationHostRules): void {
  useEffect(() => {
    const stop = eventStreamClient.subscribe([NOTICES_TOPIC, TICKETS_TOPIC], (event) => rules.onEvent(event), { onResync: () => void rules.resync() });
    let last = eventStreamClient.getState();
    const unwatch = eventStreamClient.onStateChange((state) => {
      if (last === 'fallback' && state !== 'fallback') void rules.resync();
      last = state;
    });
    return () => {
      stop();
      unwatch();
    };
  }, [rules]);
}

/**
 * Mounted once by the app (or by the plugin's provider, option `host`). For a signed-in PERSON only: follows `conversation.notices` (a new notice is read and
 * shown: a toast, or a native notification when the person chose `browser` and the browser permits it) and `conversation.tickets` (a new question opens its
 * modal when the tab is visible and no modal is open); a resync re-reads the questions. `?conversation=inbox` (the link of an external channel) opens the first
 * open question. When the signed-in person changes away, this browser's Web Push subscription is dropped.
 */
export function ConversationHost() {
  useSessionKeys(['user']);
  const inRouter = useInRouterContext();
  const user = sessionAuth.mode === 'users' && sessionAuth.isAuth() ? sessionAuth.get() : null;
  useWebPushSessionGuard(user ? user.id : null);
  if (!user) return null;
  return inRouter ? <RoutedHost key={String(user.id)} /> : <HostForPerson key={String(user.id)} navigate={assignLocation} />;
}

function RoutedHost() {
  const navigate = useNavigate();
  return <HostForPerson navigate={(path) => navigate(path)} />;
}

function HostForPerson({ navigate }: { navigate: Navigate }) {
  const [handle, setHandle] = useState<string | null>(null);
  const openRef = useRef<string | null>(null);
  openRef.current = handle;
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const rules = useMemo(
    () =>
      createConversationHostRules({
        openTickets: () => conversationNotifyApi.inbox().then((box) => box.tickets),
        notice: (id) => conversationNotifyApi.notice(id),
        display: () => conversationNotifyApi.prefs().then((prefs) => prefs.inappDisplay),
        isVisible: () => typeof document !== 'undefined' && document.visibilityState === 'visible',
        current: () => openRef.current,
        openTicket: (id) => {
          openRef.current = id;
          setHandle(id);
        },
        showNotice: async (notice, wanted) => {
          await showConversationNotice(notice, wanted, { translate: (key) => i18n.get(key), toast: (input) => toastService.notice(input), navigate: (path) => navigateRef.current(path), surface: browserSurface });
        },
      }),
    [],
  );
  useEffect(() => {
    const explicit = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('conversation') === 'inbox';
    void rules.start(explicit);
  }, [rules]);
  useHostStream(rules);
  const close = (): void => {
    if (handle !== null) rules.dismissed(handle);
    setHandle(null);
  };
  return handle === null ? null : <ConversationQuestionModal handle={handle} onClose={close} />;
}
