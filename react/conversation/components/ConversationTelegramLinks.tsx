/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { conversationApi } from '../services/conversationApi';
import { telegramChannelOf } from '../pure/channelsView';
import type { ConversationApiError, ConversationChannelDto } from '../types/conversationTypes';
import { ConversationTelegramLinksView, type IssuedTelegramCode } from './ConversationTelegramLinksView';

/** While a code is shown, the channels are read again this often (the bot consumes the code: the new link appears). */
const CODE_REFRESH_MS = 3_000;

export interface ConversationTelegramLinksProps {
  surface?: string;
  linkDisabled?: boolean;
  onCopy?: (text: string) => void;
  renderQr?: (href: string) => ReactNode;
  /** Called after a link appeared or was removed (the app reads its own channel state again). */
  onChange?: () => void;
}

const codeOf = (error: unknown): string => (typeof error === 'object' && error !== null && 'code' in error ? String((error as ConversationApiError).code) : 'UNKNOWN');

/** The person's Telegram links on the `channels` routes of the module (see `ConversationTelegramLinksView`). */
export function ConversationTelegramLinks({ surface, linkDisabled, onCopy, renderQr, onChange }: ConversationTelegramLinksProps) {
  const [channel, setChannel] = useState<ConversationChannelDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState<IssuedTelegramCode | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const linkCount = useRef<number | null>(null);

  const load = useCallback(async () => {
    try {
      const next = telegramChannelOf(await conversationApi.channels());
      setChannel(next);
      const count = next?.links.length ?? 0;
      if (linkCount.current !== null && linkCount.current !== count) onChange?.();
      linkCount.current = count;
    } catch (failure) {
      setError(codeOf(failure));
    } finally {
      setLoading(false);
    }
  }, [onChange]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!code) return undefined;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    const refresh = setInterval(() => void load(), CODE_REFRESH_MS);
    return () => {
      clearInterval(tick);
      clearInterval(refresh);
    };
  }, [code, load]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (failure) {
      setError(codeOf(failure));
    } finally {
      setBusy(false);
    }
  };

  const onLink = (instance: string) =>
    void run(async () => {
      const value = await conversationApi.telegramLinkCode(instance);
      setNow(Date.now());
      setCode({ value, linksAtRequest: channel?.links.length ?? 0 });
    });

  const onUnlink = (linkId: string) =>
    void run(async () => {
      await conversationApi.unlinkTelegram(linkId);
      setCode(null);
      await load();
    });

  return (
    <ConversationTelegramLinksView
      channel={channel}
      loading={loading}
      code={code}
      now={now}
      busy={busy}
      error={error}
      surface={surface}
      linkDisabled={linkDisabled}
      onLink={onLink}
      onUnlink={onUnlink}
      onCopy={onCopy}
      renderQr={renderQr}
    />
  );
}
