/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { useState, type FormEvent } from 'react';
import { CqLabel, cqLabel } from '../../components/ConversationText';
import { channelLabelKey, channelStateKey, channelToggleable, formDefaultsOf, notifyErrorLabelKey, prefsPatchOf } from '../pure/notifyView';
import type { ConversationNotifyPrefsDto, NotifyChannelName, NotifyPrefsPatch } from '../types/notifyTypes';
import '../../styles/tokens.css';
import '../../styles/conversation.css';
import '../styles/tokens.css';
import '../styles/notify.css';

export interface ConversationNotifyPrefsViewProps {
  prefs: ConversationNotifyPrefsDto | null;
  loading: boolean;
  /** A save is in flight: every field and button is blocked. */
  busy: boolean;
  /** The code of the last failure, or null. */
  error: string | null;
  /** `web` (default) or `quest`: the same content, the surface's look. */
  surface?: string;
  /** The time zones offered in a list (`Intl.supportedValuesOf('timeZone')`; the person's own zone is added when it is not in it); absent: a free field the server checks. */
  timeZones?: readonly string[];
  /** Leave out the list of channel switches (an app that shows its own, richer one); the quiet hours, zone and bypass stay. Off by default. */
  hideChannels?: boolean;
  /** Leave out the time zone (an app that has its own setting for it); it is then never written from here. Off by default. */
  hideTimeZone?: boolean;
  /** CX0: offer the in-app display choice (toast or browser notification); off by default (an app without `ConversationHost` would not apply it). */
  displayChoice?: boolean;
  onSave: (patch: NotifyPrefsPatch) => void;
  onToggleChannel: (channel: NotifyChannelName, enabled: boolean) => void;
}

/** The zones of the list, sorted, with the person's own one (and UTC) when the browser's list lacks it. */
function zonesOffered(zones: readonly string[], current: string): string[] {
  return [...new Set([...zones, 'UTC', ...(current ? [current] : [])])].sort((a, b) => a.localeCompare(b));
}

/**
 * The person's delivery preferences: quiet hours (both bounds or none) in their time zone, whether a critical info notice passes them, and the switch of each channel
 * the app serves (an administrator's switch-off and « not linked yet » shown under the name). Approvals and security notices are never silenced: the screen says so.
 * Required fields are marked and checked on submit; while saving the fields are blocked. Pure but for its form state (`ConversationNotifyPrefs` wraps it).
 */
export function ConversationNotifyPrefsView({ prefs, loading, busy, error, surface, timeZones, hideChannels, hideTimeZone, displayChoice, onSave, onToggleChannel }: ConversationNotifyPrefsViewProps) {
  const [invalid, setInvalid] = useState<'quietHours' | 'timezone' | null>(null);
  const className = `cq-notify cq-notify--${surface === 'quest' ? 'quest' : 'web'}`;
  if (loading && !prefs) {
    return (
      <div className={className} aria-busy="true">
        <p className="cq-muted" role="status">
          <CqLabel id="conversation.notify.prefs.loading" />
        </p>
      </div>
    );
  }
  if (!prefs) {
    return (
      <div className={className}>
        <p className="cq-modal-error" role="alert">
          <CqLabel id={notifyErrorLabelKey(error)} />
        </p>
      </div>
    );
  }
  const defaults = formDefaultsOf(prefs);
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const result = prefsPatchOf({ start: String(data.get('start') ?? ''), end: String(data.get('end') ?? ''), timezone: hideTimeZone ? defaults.timezone : String(data.get('timezone') ?? ''), criticalBypass: data.get('criticalBypass') === 'on', inappDisplay: String(data.get('inappDisplay') ?? '') });
    setInvalid(result.ok ? null : result.field);
    if (!result.ok) return;
    const { timezone, ...patch } = result.patch;
    onSave(hideTimeZone ? patch : { ...patch, timezone });
  };
  return (
    <form className={className} aria-busy={busy} onSubmit={submit} noValidate>
      <h3 className="cq-notify-heading">
        <CqLabel id="conversation.notify.prefs.title" />
      </h3>
      <p className="cq-muted">
        <CqLabel id="conversation.notify.prefs.neverMuted" />
      </p>
      <fieldset className="cq-notify-fields" disabled={busy}>
        <div className="cq-notify-row cq-notify-row--fields">
          <label className="cq-notify-label">
            <span>
              <CqLabel id="conversation.notify.prefs.quiet.start" />
            </span>
            <input className="cq-notify-input" type="time" name="start" defaultValue={defaults.start} aria-invalid={invalid === 'quietHours'} />
          </label>
          <label className="cq-notify-label">
            <span>
              <CqLabel id="conversation.notify.prefs.quiet.end" />
            </span>
            <input className="cq-notify-input" type="time" name="end" defaultValue={defaults.end} aria-invalid={invalid === 'quietHours'} />
          </label>
          {hideTimeZone ? null : <label className="cq-notify-label">
            <span>
              <CqLabel id="conversation.notify.prefs.timezone" /> <span className="cq-notify-required" aria-hidden="true">*</span>
            </span>
            {timeZones ? (
              <select className="cq-notify-input" name="timezone" defaultValue={defaults.timezone} required aria-required="true" aria-invalid={invalid === 'timezone'}>
                {zonesOffered(timeZones, defaults.timezone).map((zone) => <option key={zone} value={zone}>{zone}</option>)}
              </select>
            ) : (
              <input className="cq-notify-input" name="timezone" defaultValue={defaults.timezone} required aria-required="true" aria-invalid={invalid === 'timezone'} />
            )}
          </label>}
        </div>
        <p className="cq-muted">
          <CqLabel id="conversation.notify.prefs.quiet.help" />
        </p>
        {invalid === 'quietHours' ? (
          <p className="cq-modal-error" role="alert">
            <CqLabel id="conversation.notify.prefs.invalid.quietHours" />
          </p>
        ) : null}
        {invalid === 'timezone' ? (
          <p className="cq-modal-error" role="alert">
            <CqLabel id="conversation.notify.prefs.invalid.timezone" />
          </p>
        ) : null}
        <label className="cq-notify-row">
          <input type="checkbox" name="criticalBypass" defaultChecked={defaults.criticalBypass} />
          <span>
            <CqLabel id="conversation.notify.prefs.criticalBypass" />
          </span>
        </label>
        {displayChoice ? (
          <label className="cq-notify-label">
            <span>
              <CqLabel id="conversation.notify.prefs.display.label" />
            </span>
            <select className="cq-notify-input" name="inappDisplay" defaultValue={defaults.inappDisplay}>
              <option value="toast">{cqLabel('conversation.notify.prefs.display.toast')}</option>
              <option value="browser">{cqLabel('conversation.notify.prefs.display.browser')}</option>
            </select>
          </label>
        ) : null}
        <div className="cq-notify-row">
          <button type="submit" className="cq-action cq-action--primary" disabled={busy}>
            <CqLabel id={busy ? 'conversation.notify.prefs.saving' : 'conversation.notify.prefs.save'} />
          </button>
        </div>
      </fieldset>
      {error ? (
        <p className="cq-modal-error" role="alert">
          <CqLabel id={notifyErrorLabelKey(error)} />
        </p>
      ) : null}
      {hideChannels ? null : (
        <>
          <h4 className="cq-notify-heading">
            <CqLabel id="conversation.notify.prefs.channels" />
          </h4>
          <ul className="cq-list">
            {prefs.channels.map((channel) => {
              const state = channelStateKey(channel);
              return (
                <li key={channel.channel} className="cq-notify-channel">
                  <span className="cq-notify-channel-name">
                    <span>
                      <CqLabel id={channelLabelKey(channel.channel)} />
                    </span>
                    {state ? (
                      <span className="cq-muted">
                        <CqLabel id={state} />
                      </span>
                    ) : null}
                  </span>
                  <input
                    className="cq-notify-switch"
                    type="checkbox"
                    role="switch"
                    checked={channel.enabled}
                    disabled={busy || !channelToggleable(channel)}
                    aria-label={cqLabel(channelLabelKey(channel.channel))}
                    onChange={(event) => onToggleChannel(channel.channel, event.target.checked)}
                  />
                </li>
              );
            })}
          </ul>
        </>
      )}
    </form>
  );
}
