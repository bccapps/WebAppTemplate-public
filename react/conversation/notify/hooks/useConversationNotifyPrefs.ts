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
import type { ConversationNotifyPrefsDto, NotifyApiError, NotifyErrorCode, NotifyPrefsPatch } from '../types/notifyTypes';

const codeOf = (error: unknown): NotifyErrorCode => (error as NotifyApiError | null)?.code ?? 'UNKNOWN';

export interface ConversationNotifyPrefsState {
  prefs: ConversationNotifyPrefsDto | null;
  loading: boolean;
  busy: boolean;
  error: NotifyErrorCode | null;
  /** Saves the patch (channel switches included); resolves true when saved, the state in force replaces `prefs`. */
  save: (patch: NotifyPrefsPatch) => Promise<boolean>;
}

/** The person's delivery preferences and channel switches (`GET` / `PUT /conversation/me/prefs`): while a save is in flight `busy` is true (the view blocks its fields). */
export function useConversationNotifyPrefs(): ConversationNotifyPrefsState {
  const [prefs, setPrefs] = useState<ConversationNotifyPrefsDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<NotifyErrorCode | null>(null);

  useEffect(() => {
    let alive = true;
    conversationNotifyApi
      .prefs()
      .then((next) => alive && setPrefs(next))
      .catch((failure) => alive && setError(codeOf(failure)))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, []);

  const save = useCallback(async (patch: NotifyPrefsPatch): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      setPrefs(await conversationNotifyApi.updatePrefs(patch));
      return true;
    } catch (failure) {
      setError(codeOf(failure));
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  return { prefs, loading, busy, error, save };
}
