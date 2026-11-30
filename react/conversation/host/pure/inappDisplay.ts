/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The in-app display of a notice while the app is open (lot CX0, the rules of `interaction`'s host): a toast, or a native notification when the person chose
// `browser` AND the browser permits it; any failure of the native path falls back to the toast (nothing is lost). Pure: the browser is injected.

import type { InappDisplay } from '../../notify/types/notifyTypes';

/** `Notification.permission`, or `unsupported` without the Notification API. */
export type BrowserPermission = NotificationPermission | 'unsupported';

/** `native` only for the `browser` display with the permission `granted`; the toast otherwise (`default`, `denied`, `unsupported`, the `toast` display). */
export function decideInappDisplay(wanted: InappDisplay | null | undefined, permission: BrowserPermission): 'native' | 'toast' {
  return wanted === 'browser' && permission === 'granted' ? 'native' : 'toast';
}

/** Stable per target: a repeat replaces the previous notification or toast instead of stacking. */
export function noticeTag(notice: { id: string; url?: string | null }): string {
  return notice.url ? `vx-conversation:${notice.url}` : `vx-conversation:${notice.id}`;
}

/** Whether to offer « Enable browser notifications »: only for the `browser` display, while the browser can still ask, and not dismissed. */
export function shouldPromptForPermission(wanted: InappDisplay | null | undefined, permission: BrowserPermission, dismissed: boolean): boolean {
  return wanted === 'browser' && permission === 'default' && !dismissed;
}

/** What the host needs from the browser to show a notice. */
export interface NoticeSurface {
  permission(): BrowserPermission;
  /** Shows a native notification; resolves false when it could not (no service worker, blocked, thrown). */
  showNative(input: { title: string; body: string; tag: string; url: string | null }): Promise<boolean>;
  showToast(): void;
}

/** Shows one notice natively when the rule says so AND the browser really shows it, the toast otherwise. Never throws. */
export async function displayNotice(wanted: InappDisplay | null | undefined, input: { title: string; body: string; tag: string; url: string | null }, surface: NoticeSurface): Promise<'native' | 'toast'> {
  let permission: BrowserPermission;
  try {
    permission = surface.permission();
  } catch {
    permission = 'unsupported';
  }
  if (decideInappDisplay(wanted, permission) === 'native') {
    const shown = await surface.showNative(input).catch(() => false);
    if (shown) return 'native';
  }
  surface.showToast();
  return 'toast';
}
