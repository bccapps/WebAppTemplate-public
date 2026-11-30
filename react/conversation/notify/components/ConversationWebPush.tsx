/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { useWebPushSubscription } from '../hooks/useWebPushSubscription';
import { ConversationWebPushView } from './ConversationWebPushView';

export interface ConversationWebPushProps {
  /** `web` (default) or `quest`. */
  surface?: string;
}

/** This browser's Web Push subscription on the `webpush` route of the module (see `ConversationWebPushView`). The app registers its service worker and calls `installConversationPushHandlers` in it. */
export function ConversationWebPush({ surface }: ConversationWebPushProps) {
  const { state, busy, error, enable, disable } = useWebPushSubscription();
  return <ConversationWebPushView state={state} busy={busy} error={error} surface={surface} onEnable={() => void enable()} onDisable={() => void disable()} />;
}
