/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { CqLabel } from '../../components/ConversationText';
import { notifyErrorLabelKey } from '../pure/notifyView';
import type { WebPushUiState } from '../pure/pushSubscription';
import '../../styles/tokens.css';
import '../../styles/conversation.css';
import '../styles/tokens.css';
import '../styles/notify.css';

export interface ConversationWebPushViewProps {
  state: WebPushUiState;
  /** A call is in flight: the button is disabled. */
  busy: boolean;
  /** The code of the last failure, or null. */
  error: string | null;
  surface?: string;
  onEnable: () => void;
  onDisable: () => void;
}

const MESSAGES: Record<Exclude<WebPushUiState['kind'], 'off' | 'on'>, string> = {
  loading: 'conversation.notify.webpush.loading',
  unavailable: 'conversation.notify.webpush.unavailable',
  unsupported: 'conversation.notify.webpush.unsupported',
  denied: 'conversation.notify.webpush.denied',
};

/** This browser's Web Push: why it cannot be used (not available on the server, not supported, permission refused), or the button that turns it on or off. Pure. */
export function ConversationWebPushView({ state, busy, error, surface, onEnable, onDisable }: ConversationWebPushViewProps) {
  const className = `cq-notify cq-notify--${surface === 'quest' ? 'quest' : 'web'}`;
  const message = state.kind === 'off' || state.kind === 'on' ? null : MESSAGES[state.kind];
  return (
    <div className={className} aria-busy={busy || state.kind === 'loading'}>
      <h3 className="cq-notify-heading">
        <CqLabel id="conversation.notify.webpush.title" />
      </h3>
      {message ? (
        <p className="cq-muted" role="status">
          <CqLabel id={message} />
        </p>
      ) : (
        <div className="cq-notify-row">
          <span className="cq-muted">
            <CqLabel id={state.kind === 'on' ? 'conversation.notify.webpush.enabled' : 'conversation.notify.webpush.hint'} />
          </span>
          <button type="button" className={state.kind === 'on' ? 'cq-action cq-action--neutral' : 'cq-action cq-action--primary'} disabled={busy} onClick={state.kind === 'on' ? onDisable : onEnable}>
            <CqLabel id={state.kind === 'on' ? 'conversation.notify.webpush.disable' : 'conversation.notify.webpush.enable'} />
          </button>
        </div>
      )}
      {error ? (
        <p className="cq-modal-error" role="alert">
          <CqLabel id={notifyErrorLabelKey(error)} />
        </p>
      ) : null}
    </div>
  );
}
