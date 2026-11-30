/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import type { ReactNode } from 'react';
import { botNameOf, botScopeKey, channelErrorLabelKey, codeUsable, CODE_URGENT_SECONDS, formatSeconds, linkRowsOf, secondsUntil, startCommandOf, telegramDeepLink } from '../pure/channelsView';
import type { ConversationChannelDto, ConversationLinkCodeDto } from '../types/conversationTypes';
import { CqLabel, cqLabel } from './ConversationText';
import '../styles/tokens.css';
import '../styles/conversation.css';

/** A code just issued, with the number of linked accounts when it was asked for (a new link means the bot consumed it). */
export interface IssuedTelegramCode {
  value: ConversationLinkCodeDto;
  linksAtRequest: number;
}

export interface ConversationTelegramLinksViewProps {
  channel: ConversationChannelDto | null;
  loading: boolean;
  code: IssuedTelegramCode | null;
  /** The clock (ms): the view is a pure function of its props. */
  now: number;
  /** A call is in flight: every button is disabled. */
  busy: boolean;
  /** The code of the last failure, or null. */
  error: string | null;
  /** `web` (default) or `quest`: the same content, the surface's look. */
  surface?: string;
  /** The app turned linking off here (its channel switched off): links can still be removed. */
  linkDisabled?: boolean;
  onLink: (instance: string) => void;
  onUnlink: (linkId: string) => void;
  /** Copies `/start <code>` (absent: no copy button). */
  onCopy?: (text: string) => void;
  /** Draws a QR code of the deep link (absent: none). */
  renderQr?: (href: string) => ReactNode;
}

function CodePanel({ code, linksNow, now, busy, onLink, onCopy, renderQr }: { code: IssuedTelegramCode; linksNow: number; now: number; busy: boolean; onLink: (instance: string) => void; onCopy?: (text: string) => void; renderQr?: (href: string) => ReactNode }) {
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
  const href = telegramDeepLink(value.username, value.code);
  const left = secondsUntil(value.expiresAt, now);
  const command = startCommandOf(value.code);
  return (
    <div className="cq-channels-code">
      <p className="cq-modal-hint">
        <CqLabel id={href ? 'conversation.channels.code.help' : 'conversation.channels.code.helpNoLink'} />
      </p>
      <div className="cq-channels-code-body">
        {href && renderQr ? renderQr(href) : null}
        <div className="cq-channels-code-text">
          {href ? (
            <a className="cq-action cq-action--primary cq-channels-open" href={href} target="_blank" rel="noopener noreferrer">
              <CqLabel id="conversation.channels.code.open" />
            </a>
          ) : null}
          <code className="cq-channels-command">{command}</code>
          {onCopy ? (
            <button type="button" className="cq-action cq-action--neutral" onClick={() => onCopy(command)}>
              <CqLabel id="conversation.channels.code.copy" />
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
 * The person's Telegram: the bots they may link an account to (the operator's, their own), their linked accounts (label, bot, date, unlink) and,
 * once asked, the one-time link code (deep link, `/start <code>`, countdown). Pure: no hook (`ConversationTelegramLinks` wraps it).
 */
export function ConversationTelegramLinksView(props: ConversationTelegramLinksViewProps) {
  const { channel, loading, code, now, busy, error, surface, linkDisabled, onLink, onUnlink, onCopy, renderQr } = props;
  const rows = linkRowsOf(channel);
  const className = `cq-channels cq-channels--${surface === 'quest' ? 'quest' : 'web'}`;
  if (loading && !channel) {
    return (
      <div className={className} aria-busy="true">
        <p className="cq-muted" role="status">
          <CqLabel id="conversation.channels.loading" />
        </p>
      </div>
    );
  }
  if (!channel || !channel.available) {
    return (
      <div className={className}>
        <p className="cq-muted" role="status">
          <CqLabel id="conversation.channels.unavailable" />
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
      <ul className="cq-list cq-channels-bots">
        {channel.bots.map((bot) => (
          <li key={bot.instance} className="cq-list-item">
            <span className="cq-list-title">
              {botNameOf(bot)} <span className="cq-muted">(<CqLabel id={botScopeKey(bot.scope)} />)</span>
            </span>
            <button type="button" className="cq-action cq-action--neutral" disabled={busy || linkDisabled} onClick={() => onLink(bot.instance)}>
              <CqLabel id="conversation.channels.link" />
            </button>
          </li>
        ))}
      </ul>
      {code ? <CodePanel code={code} linksNow={channel.links.length} now={now} busy={busy} onLink={onLink} onCopy={onCopy} renderQr={renderQr} /> : null}
      <h4 className="cq-channels-heading">
        <CqLabel id="conversation.channels.links" />
      </h4>
      {rows.length === 0 ? (
        <p className="cq-muted">
          <CqLabel id="conversation.channels.noLink" />
        </p>
      ) : (
        <ul className="cq-list cq-channels-links">
          {rows.map(({ link, bot }) => (
            <li key={link.id} className="cq-list-item">
              <span className="cq-list-title">
                {link.label ?? cqLabel('conversation.channels.noLabel')}
                <span className="cq-muted"> · {bot ? botNameOf(bot) : link.instance} · {new Date(link.createdAt).toLocaleDateString()}</span>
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
