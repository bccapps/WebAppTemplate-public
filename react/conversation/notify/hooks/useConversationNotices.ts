/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The in-app box is read over REST and kept fresh by the `conversation.notices` stream (`useLiveResource`: invalidations only, polling only while the stream is unavailable).
import { useCallback, useState } from 'react';
import { useLiveResource } from '../../../common/core/events/useLiveResource';
import { conversationNotifyApi } from '../services/notifyApi';
import type { ConversationNoticeDto, NotifyApiError, NotifyErrorCode } from '../types/notifyTypes';

export const NOTICES_TOPIC = 'conversation.notices';
const FALLBACK_POLL_MS = 60_000;

const codeOf = (error: unknown): NotifyErrorCode => (error as NotifyApiError | null)?.code ?? 'UNKNOWN';

export interface ConversationNoticesState {
  notices: ConversationNoticeDto[];
  unread: number;
  loading: boolean;
  error: NotifyErrorCode | null;
  /** Reads (acknowledges) one notice; the list is read again. */
  read: (id: string) => Promise<void>;
}

/** The person's in-app box, live. */
export function useConversationNotices(): ConversationNoticesState {
  const live = useLiveResource(() => conversationNotifyApi.notices(), { topics: [NOTICES_TOPIC], fallbackPollMs: FALLBACK_POLL_MS });
  const [error, setError] = useState<NotifyErrorCode | null>(null);
  const { refetch } = live;
  const read = useCallback(
    async (id: string): Promise<void> => {
      setError(null);
      try {
        await conversationNotifyApi.readNotice(id);
      } catch (failure) {
        setError(codeOf(failure));
      }
      await refetch();
    },
    [refetch],
  );
  return { notices: live.data?.notices ?? [], unread: live.data?.unread ?? 0, loading: live.loading, error, read };
}
