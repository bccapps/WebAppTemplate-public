/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// What the notification screens show, decided from the server's answer and nothing else: pure functions (no browser API, no i18n).

import type { ConversationNotifyChannelDto, ConversationNotifyPrefsDto, NoticeCategory, NotifyErrorCode, NotifyPrefsPatch } from '../types/notifyTypes';
import { NOTIFY_ERROR_CODES } from '../types/notifyTypes';

export const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** The label of an error code (a known code of the module, else `UNKNOWN`). */
export function notifyErrorLabelKey(code: string | null | undefined): string {
  return `conversation.notify.error.${(NOTIFY_ERROR_CODES as readonly string[]).includes(String(code)) ? code : 'UNKNOWN'}`;
}

export const channelLabelKey = (channel: string): string => `conversation.notify.channel.${channel}`;

/** What a channel row says under its name: an administrator's switch-off, why it cannot send yet, or nothing. */
export function channelStateKey(channel: ConversationNotifyChannelDto): string | null {
  if (channel.adminDisabled) return 'conversation.notify.channel.adminDisabled';
  if (!channel.ready) return `conversation.notify.channel.notReady.${channel.notReadyCode === 'NOT_CONFIGURED' ? 'NOT_CONFIGURED' : 'NOT_LINKED'}`;
  return null;
}

/** The person can flip the switch: never against an administrator's switch-off, and turning ON needs a channel able to send (turning OFF is always theirs). */
export function channelToggleable(channel: ConversationNotifyChannelDto): boolean {
  return !channel.adminDisabled && (channel.enabled || channel.ready);
}

export const noticeToneClass = (category: NoticeCategory, priority: string): string => `cq-notice--${priority === 'critical' ? 'critical' : category}`;

const PATH_BASE = 'https://app.invalid';

/** The link of a notice as an anchor target: a path of the app (`/…`, not `//`, and not a path that NORMALISES to `//`: `/.//host`, `/%2e//host`, `/a/..//host`) only; anything else is not a link. */
export function noticeHref(url: string | null | undefined): string | null {
  if (typeof url !== 'string' || !/^\/(?!\/)[^\s\\]*$/.test(url)) return null;
  try {
    const target = new URL(url, PATH_BASE);
    return target.origin === PATH_BASE && !target.pathname.startsWith('//') ? url : null;
  } catch {
    return null;
  }
}

/** A date for a box entry, in the app's language; empty when the clock value is not a date. */
export function formatWhen(ms: number, lang: string): string {
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return date.toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    return date.toLocaleString();
  }
}

export type PrefsFormResult = { ok: true; patch: NotifyPrefsPatch } | { ok: false; field: 'quietHours' | 'timezone' };

/**
 * The patch a preferences form makes: quiet hours both bounds or neither (a bound alone is refused: the same rule as the server's), the time zone as typed (the server
 * knows the IANA names), the critical bypass as a checkbox. Channel switches are saved on their own (`channels`).
 */
export function prefsPatchOf(form: { start: string; end: string; timezone: string; criticalBypass: boolean; inappDisplay?: string }): PrefsFormResult {
  const start = form.start.trim();
  const end = form.end.trim();
  if ((start === '') !== (end === '') || (start !== '' && (!HHMM.test(start) || !HHMM.test(end)))) return { ok: false, field: 'quietHours' };
  const timezone = form.timezone.trim();
  if (timezone === '' || timezone.length > 64) return { ok: false, field: 'timezone' };
  const display: Pick<NotifyPrefsPatch, 'inappDisplay'> = form.inappDisplay === 'toast' || form.inappDisplay === 'browser' ? { inappDisplay: form.inappDisplay } : {};
  return { ok: true, patch: { quietHours: start === '' ? null : { start, end }, timezone, criticalBypass: form.criticalBypass, ...display } };
}

/** The first quiet-hours / zone values to show in the form. */
export function formDefaultsOf(prefs: ConversationNotifyPrefsDto): { start: string; end: string; timezone: string; criticalBypass: boolean; inappDisplay: string } {
  return { start: prefs.quietHours?.start ?? '', end: prefs.quietHours?.end ?? '', timezone: prefs.timezone, criticalBypass: prefs.criticalBypass, inappDisplay: prefs.inappDisplay ?? 'toast' };
}

export type { NotifyErrorCode };
