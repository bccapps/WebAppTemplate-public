/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { useEffect, useState } from 'react';
import { sessionAuth } from '../../../common/auth/sessionAuth';
import { useSessionKeys } from '../../../common/hooks/useSessionKeys';
import { CqLabel } from '../../components/ConversationText';
import { conversationNotifyApi } from '../../notify/services/notifyApi';
import type { InappDisplay } from '../../notify/types/notifyTypes';
import { dismissBrowserPrompt, requestBrowserPermission, useBrowserPermissionState } from '../browser/browserNotifications';
import { shouldPromptForPermission, type BrowserPermission } from '../pure/inappDisplay';
import '../styles/tokens.css';
import '../styles/host.css';

export interface ConversationBrowserPromptViewProps {
  wanted: InappDisplay | null;
  permission: BrowserPermission;
  dismissed: boolean;
  onEnable: () => void;
  onDismiss: () => void;
}

/** « Enable browser notifications »: only for a person who chose the `browser` display, while the browser can still ask, and not dismissed. Pure. */
export function ConversationBrowserPromptView({ wanted, permission, dismissed, onEnable, onDismiss }: ConversationBrowserPromptViewProps) {
  if (!shouldPromptForPermission(wanted, permission, dismissed)) return null;
  return (
    <div className="cq-prompt" role="region" aria-live="polite">
      <span className="cq-prompt-text">
        <CqLabel id="conversation.host.prompt.text" />
      </span>
      <button type="button" className="cq-prompt-enable" onClick={onEnable}>
        <CqLabel id="conversation.host.prompt.enable" />
      </button>
      <button type="button" className="cq-prompt-dismiss" onClick={onDismiss}>
        <CqLabel id="conversation.host.prompt.dismiss" />
      </button>
    </div>
  );
}

/**
 * The prompt for a signed-in person (the successor of `interaction`'s `BrowserNotificationPrompt`): it reads the person's display choice (`GET /me/prefs`) and
 * the browser's permission, and asks the permission from the click only. The app places it where it wants (a page, a dashboard).
 */
export function ConversationBrowserPrompt() {
  useSessionKeys(['user']);
  const signedIn = sessionAuth.mode === 'users' && sessionAuth.isAuth();
  const [wanted, setWanted] = useState<InappDisplay | null>(null);
  const { permission, dismissed } = useBrowserPermissionState();
  useEffect(() => {
    if (!signedIn) return;
    conversationNotifyApi.prefs().then((prefs) => setWanted(prefs.inappDisplay), () => setWanted(null));
  }, [signedIn]);
  if (!signedIn) return null;
  return <ConversationBrowserPromptView wanted={wanted} permission={permission} dismissed={dismissed} onEnable={() => void requestBrowserPermission()} onDismiss={dismissBrowserPrompt} />;
}
