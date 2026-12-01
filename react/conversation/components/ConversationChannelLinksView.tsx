/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { channelErrorLabelKey, channelLabelKey, codeUsable, CODE_URGENT_SECONDS, formatSeconds, linkMessageOf, linkRowsOf, secondsUntil } from '../pure/channelsView';
import type { ConversationChannelDto, ConversationLinkCodeDto } from '../types/conversationTypes';
import { CqLabel, cqLabel } from './ConversationText';
import '../styles/tokens.css';
import '../styles/conversation.css';

/** A code just issued, with the number of linked accounts when it was asked for (a new link means the channel consumed it). */
export interface IssuedChannelCode {
  value: ConversationLinkCodeDto;
  linksAtRequest: number;
}

export interface ConversationChannelLinksViewProps {
  /** The channel's name (`slack`, `email`): its words. */
  name: string;
  channel: ConversationChannelDto | null;
  loading: boolean;
  code: IssuedChannelCode | null;
  /** The clock (ms): the view is a pure function of its props. */
  now: number;
  busy: boolean;
  error: string | null;
  /** `web` (default) or `quest`: the same content, the surface's look. */
  surface?: string;
  /** The app turned linking off here (its channel switched off): links can still be removed. */
  linkDisabled?: boolean;
  onLink: (instance: string) => void;
  onUnlink: (linkId: string) => void;
  /** Copies the message to send (absent: no copy button). */
  onCopy?: (text: string) => void;
}

function CodePanel({ name, code, linksNow, now, busy, onLink, onCopy }: { name: string; code: IssuedChannelCode; linksNow: number; now: number; busy: boolean; onLink: (instance: string) => void; onCopy?: (text: string) => void }) {
  const { value } = code;
  if (!codeUsable(value, now, code.linksAtRequest, linksNow)) {
    const linked = linksNow > code.linksAtRequest;
    return (
      <div className="cq-channels-code" role="status">
        <p className="cq-modal-hint">
          <CqLabel id={linked ? 'conversation.channels.code.used' : 'conversation.channels.code.expired'} />
        </p>
        {linked ? null : (
          <button type="button" className="cq-action cq-action--neutral" disabled={busy} onClick={() => onLink(value.instance)}>
            <CqLabel id="conversation.channels.code.new" />
          </button>
        )}
      </div>
    );
  }
  const message = linkMessageOf(name, value.code);
  const left = secondsUntil(value.expiresAt, now);
  return (
    <div className="cq-channels-code">
      <p className="cq-modal-hint">
        <CqLabel id={channelLabelKey(name, 'codeHelp')} params={{ address: value.address ?? '', workspace: value.username ?? value.instance }} />
      </p>
      <div className="cq-channels-code-body">
        <div className="cq-channels-code-text">
          <code className="cq-channels-command">{message}</code>
          {onCopy ? (
            <button type="button" className="cq-action cq-action--neutral" onClick={() => onCopy(message)}>
              <CqLabel id={channelLabelKey(name, 'copy')} />
            </button>
          ) : null}
          <span className={left < CODE_URGENT_SECONDS ? 'cq-countdown cq-countdown--urgent' : 'cq-countdown'}>
            <CqLabel id="conversation.channels.code.expiresIn" params={{ time: formatSeconds(left) }} />
          </span>
        </div>
      </div>
    </div>
  );
}

/**
 * Lots C9.1, C9.2 — the person's accounts on a channel linked by a one-time code (Slack: a workspace of the hub's app; e-mail: the hub's inbound mailbox):
 * the instances they may link through, their linked accounts (label, date, unlink) and, once asked, the code with what to send and from where. Pure: no
 * hook (`ConversationChannelLinks` wraps it).
 */
export function ConversationChannelLinksView(props: ConversationChannelLinksViewProps) {
  const { name, channel, loading, code, now, busy, error, surface, linkDisabled, onLink, onUnlink, onCopy } = props;
  const rows = linkRowsOf(channel);
  const className = `cq-channels cq-channels--${surface === 'quest' ? 'quest' : 'web'}`;
  if (loading && !channel) {
    return (
      <div className={className} aria-busy="true">
        <p className="cq-muted" role="status">
          <CqLabel id={channelLabelKey(name, 'loading')} />
        </p>
      </div>
    );
  }
  // A channel that is off for everyone stays visible to a person who still holds a link on it (she can remove it): the « unavailable » line, then her links below.
  if (!channel || (!channel.available && channel.links.length === 0)) {
    return (
      <div className={className}>
        <p className="cq-muted" role="status">
          <CqLabel id={channelLabelKey(name, 'unavailable')} />
        </p>
        {error ? (
          <p className="cq-modal-error" role="alert">
            <CqLabel id={channelErrorLabelKey(error)} />
          </p>
        ) : null}
      </div>
    );
  }
  return (
    <div className={className} aria-busy={busy}>
      {channel.available ? null : (
        <p className="cq-muted" role="status">
          <CqLabel id={channelLabelKey(name, 'unavailable')} />
        </p>
      )}
      <ul className="cq-list cq-channels-bots">
        {channel.bots.map((bot) => (
          <li key={bot.instance} className="cq-list-item">
            <span className="cq-list-title">{bot.address ?? bot.username ?? bot.instance}</span>
            <button type="button" className="cq-action cq-action--neutral" disabled={busy || linkDisabled} onClick={() => onLink(bot.instance)}>
              <CqLabel id={channelLabelKey(name, 'link')} />
            </button>
          </li>
        ))}
      </ul>
      {code ? <CodePanel name={name} code={code} linksNow={channel.links.length} now={now} busy={busy} onLink={onLink} onCopy={onCopy} /> : null}
      <h4 className="cq-channels-heading">
        <CqLabel id={channelLabelKey(name, 'links')} />
      </h4>
      {rows.length === 0 ? (
        <p className="cq-muted">
          <CqLabel id={channelLabelKey(name, 'noLink')} />
        </p>
      ) : (
        <ul className="cq-list cq-channels-links">
          {rows.map(({ link, bot }) => (
            <li key={link.id} className="cq-list-item">
              <span className="cq-list-title">
                {link.label ?? cqLabel(channelLabelKey(name, 'noLabel'))}
                <span className="cq-muted"> · {bot?.username ?? link.instance} · {new Date(link.createdAt).toLocaleDateString()}</span>
              </span>
              <button type="button" className="cq-action cq-action--danger" disabled={busy} onClick={() => onUnlink(link.id)}>
                <CqLabel id="conversation.channels.unlink" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {error ? (
        <p className="cq-modal-error" role="alert">
          <CqLabel id={channelErrorLabelKey(error)} />
        </p>
      ) : null}
    </div>
  );
}
