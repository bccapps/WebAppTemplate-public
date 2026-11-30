/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// One notice as a toast or a native notification; the environment is injected (the host wires the real i18n, ToastService, router and browser surface), so
// the fallback paths are tested without a DOM.

import type { ToastNotice, ToastNoticeText } from '../../../common/core/toast/ToastService';
import { noticeHref } from '../../notify/pure/notifyView';
import type { ConversationNoticeDto, InappDisplay } from '../../notify/types/notifyTypes';
import type { ConversationText } from '../../types/conversationTypes';
import { renderText } from '../../pure/text';
import { displayNotice, noticeTag, type NoticeSurface } from './inappDisplay';

const LEVEL: Record<string, ToastNotice['level']> = { info: 'info', approval: 'warning', security: 'error' };

/** A core text as the toast takes it (its named params are strings or numbers: a boolean is written as a word). */
export function toastTextOf(text: ConversationText | null): ToastNoticeText | null {
  if (text === null || 'raw' in text) return text;
  return text.params === undefined ? { key: text.key } : { key: text.key, params: Object.fromEntries(Object.entries(text.params).map(([name, value]) => [name, typeof value === 'boolean' ? String(value) : value])) };
}

export interface ShowNoticeEnv {
  translate(key: string): string;
  toast(notice: ToastNotice): void;
  /** Opens a path of the app (the router when there is one). */
  navigate(path: string): void;
  /** The browser side, given the toast to fall back to. */
  surface(showToast: () => void): NoticeSurface;
}

/** Shows one notice: a `critical` one as an error toast; a click opens its link (a path of the app only, `noticeHref`). Never throws. */
export async function showConversationNotice(notice: ConversationNoticeDto, wanted: InappDisplay, env: ShowNoticeEnv): Promise<'native' | 'toast'> {
  const href = noticeHref(notice.url);
  const tag = noticeTag(notice);
  const toast = (): void =>
    env.toast({
      id: tag,
      level: notice.priority === 'critical' ? 'error' : (LEVEL[notice.category] ?? 'info'),
      title: toastTextOf(notice.title) ?? { raw: '' },
      body: toastTextOf(notice.body),
      hint: { key: 'conversation.host.openHint' },
      onOpen: href === null ? undefined : () => env.navigate(href),
    });
  const title = renderText(notice.title, env.translate);
  const body = renderText(notice.body, env.translate);
  return displayNotice(wanted, { title, body, tag, url: href }, env.surface(toast));
}
