/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { useCallback, useMemo } from 'react';
import { useConversationNotifyPrefs } from '../hooks/useConversationNotifyPrefs';
import type { NotifyChannelName, NotifyPrefsPatch } from '../types/notifyTypes';
import { ConversationNotifyPrefsView } from './ConversationNotifyPrefsView';

export interface ConversationNotifyPrefsProps {
  /** `web` (default) or `quest`. */
  surface?: string;
  /** CX0: offer the in-app display choice (toast or browser notification): only where the app mounts `ConversationHost`, which applies it. */
  displayChoice?: boolean;
  /** Leave out the list of channel switches (an app that shows its own, richer one). */
  hideChannels?: boolean;
  /** Leave out the time zone (an app that has its own setting for it); it is then never written from here. */
  hideTimeZone?: boolean;
}

/** The IANA zones the browser knows (a hint for the field; the server checks the name). */
function browserTimeZones(): readonly string[] | undefined {
  const intl = Intl as unknown as { supportedValuesOf?: (key: string) => string[] };
  return typeof intl.supportedValuesOf === 'function' ? intl.supportedValuesOf('timeZone') : undefined;
}

/** The person's delivery preferences and channel switches on the `prefs` route of the module (see `ConversationNotifyPrefsView`). */
export function ConversationNotifyPrefs({ surface, displayChoice, hideChannels, hideTimeZone }: ConversationNotifyPrefsProps) {
  const { prefs, loading, busy, error, save } = useConversationNotifyPrefs();
  const timeZones = useMemo(browserTimeZones, []);
  const onSave = useCallback((patch: NotifyPrefsPatch) => void save(patch), [save]);
  const onToggle = useCallback((channel: NotifyChannelName, enabled: boolean) => void save({ channels: { [channel]: enabled } }), [save]);
  return <ConversationNotifyPrefsView prefs={prefs} loading={loading} busy={busy} error={error} surface={surface} timeZones={timeZones} hideChannels={hideChannels} hideTimeZone={hideTimeZone} displayChoice={displayChoice} onSave={onSave} onToggleChannel={onToggle} />;
}
