/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { CqLabel, CqText } from '../../components/ConversationText';
import { formatWhen, noticeHref, noticeToneClass, notifyErrorLabelKey } from '../pure/notifyView';
import type { ConversationNoticeDto } from '../types/notifyTypes';
import '../../styles/tokens.css';
import '../../styles/conversation.css';
import '../styles/tokens.css';
import '../styles/notify.css';

export interface ConversationNoticesViewProps {
  notices: ConversationNoticeDto[];
  unread: number;
  loading: boolean;
  /** The code of the last failure, or null. */
  error: string | null;
  /** The app's language, for the dates. */
  lang: string;
  surface?: string;
  onRead: (id: string) => void;
}

/** The person's in-app box: each notice with its kind (security, approval, info, critical), words, date, a link when it is a path of the app, and « mark as read ». Pure. */
export function ConversationNoticesView({ notices, unread, loading, error, lang, surface, onRead }: ConversationNoticesViewProps) {
  const className = `cq-notify cq-notify--${surface === 'quest' ? 'quest' : 'web'}`;
  return (
    <div className={className} aria-busy={loading}>
      <h3 className="cq-notify-heading">
        <CqLabel id="conversation.notify.notices.title" />
        {unread > 0 ? (
          <span className="cq-muted">
            {' '}
            (<CqLabel id="conversation.notify.notices.unread" params={{ count: unread }} />)
          </span>
        ) : null}
      </h3>
      {error ? (
        <p className="cq-modal-error" role="alert">
          <CqLabel id={notifyErrorLabelKey(error)} />
        </p>
      ) : null}
      {!loading && notices.length === 0 ? (
        <p className="cq-muted" role="status">
          <CqLabel id="conversation.notify.notices.empty" />
        </p>
      ) : (
        <ul className="cq-list">
          {notices.map((notice) => {
            const href = noticeHref(notice.url);
            return (
              <li key={notice.id} className={`cq-notice ${noticeToneClass(notice.category, notice.priority)}${notice.read ? '' : ' cq-notice--unread'}`} data-category={notice.category}>
                <span className="cq-notice-title">
                  <CqText text={notice.title} />
                </span>
                {notice.body ? (
                  <span className="cq-notice-body">
                    <CqText text={notice.body} />
                  </span>
                ) : null}
                <span className="cq-notice-actions">
                  <span className="cq-muted">
                    <CqLabel id={`conversation.notify.notices.category.${notice.category}`} /> · {formatWhen(notice.createdAt, lang)}
                  </span>
                  {href ? (
                    <a className="cq-notice-link" href={href}>
                      <CqLabel id="conversation.notify.notices.open" />
                    </a>
                  ) : null}
                  {notice.read ? null : (
                    <button type="button" className="cq-action cq-action--neutral" onClick={() => onRead(notice.id)}>
                      <CqLabel id="conversation.notify.notices.markRead" />
                    </button>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
