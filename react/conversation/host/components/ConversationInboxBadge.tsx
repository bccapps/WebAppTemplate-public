/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { useLiveResource } from '../../../common/core/events/useLiveResource';
import { cqLabel } from '../../components/ConversationText';
import { TICKETS_TOPIC } from '../../hooks/useConversationTicket';
import { NOTICES_TOPIC } from '../../notify/hooks/useConversationNotices';
import { conversationNotifyApi } from '../../notify/services/notifyApi';
import { badgeText } from '../pure/badge';
import '../styles/tokens.css';
import '../styles/host.css';

export interface ConversationInboxBadgeProps {
  onOpen?: () => void;
}

/** The person's inbox count for a header (`GET /me/inbox`, live on the module's two topics); a click opens the app's page. */
export function ConversationInboxBadge({ onOpen }: ConversationInboxBadgeProps) {
  const live = useLiveResource(() => conversationNotifyApi.inbox(), { topics: [NOTICES_TOPIC, TICKETS_TOPIC], fallbackPollMs: 60_000 });
  const text = badgeText(live.data?.tickets.length ?? 0, live.data?.unread ?? 0);
  return (
    <button type="button" className="cq-badge" onClick={onOpen} aria-label={cqLabel('conversation.host.badge.label', { count: text ?? '0' })}>
      <span aria-hidden="true">&#128276;</span>
      {text === null ? null : <span className="cq-badge-count">{text}</span>}
    </button>
  );
}
